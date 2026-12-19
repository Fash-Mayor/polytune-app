import { supabase } from "../utils/supabase";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { LruCache } from "../utils/lruCache";
import {
  SONG_LESSON_LRU_MAX_ENTRIES,
  songLessonLruCache,
} from "./localCache";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import { buildCanonicalSongKey } from "../utils/songMastery";
import { DEFAULT_LEARNER_LEVEL } from "../utils/learnerLevel";
import type {
  LearnerLevel,
  SongLesson,
  SongLessonQuota,
  SongLessonRegenQuota,
} from "../types/learning";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

const MAX_CACHED_LESSONS_PER_USER = SONG_LESSON_LRU_MAX_ENTRIES;
const SONG_LESSON_FETCH_TIMEOUT_MS = 30_000;
const SONG_LESSON_TIMEOUT_MESSAGE =
  "Song Lesson timed out. Please check your connection and try again.";

function resolveSongLessonUrl(): string {
  if (SUPABASE_FUNCTION_URL.includes("/fetch-lyrics")) {
    return SUPABASE_FUNCTION_URL.replace("/fetch-lyrics", "/song-lesson");
  }
  const base = SUPABASE_URL.replace(/\/+$/, "");
  return `${base}/functions/v1/song-lesson`;
}

const SONG_LESSON_URL = resolveSongLessonUrl();

export class SongLessonQuotaError extends Error {
  quota?: SongLessonQuota;

  constructor(message: string, quota?: SongLessonQuota) {
    super(message);
    this.name = "SongLessonQuotaError";
    this.quota = quota;
  }
}

export class SongLessonLyricsRequiredError extends Error {
  constructor(
    message = "Play this song once with lyrics loaded to generate its Song Lesson.",
  ) {
    super(message);
    this.name = "SongLessonLyricsRequiredError";
  }
}

export class SongLessonEncoreRequiredError extends Error {
  constructor(
    message = "Generating a fresh Song Lesson & Quiz is a PolyTune Encore perk.",
  ) {
    super(message);
    this.name = "SongLessonEncoreRequiredError";
  }
}

export class SongLessonRegenQuotaError extends Error {
  regenQuota?: SongLessonRegenQuota;
  isTrialCap: boolean;

  constructor(
    message: string,
    regenQuota?: SongLessonRegenQuota,
    isTrialCap = false,
  ) {
    super(message);
    this.name = "SongLessonRegenQuotaError";
    this.regenQuota = regenQuota;
    this.isTrialCap = isTrialCap;
  }
}

export type FetchSongLessonInput = {
  userId?: string | null;
  trackTitle: string;
  artistName: string;
  targetLanguage?: TargetLanguageCode;
  learnerLevel?: LearnerLevel;
  lyricsLines?: string[];
  regenerate?: boolean;
  avoidKeyWords?: string[];
};

export type FetchSongLessonResult = {
  songKey: string;
  lesson: SongLesson;
  cached: boolean;
  regenerated?: boolean;
  quota?: SongLessonQuota;
  regenQuota?: SongLessonRegenQuota;
};

const memoryCache = new LruCache<string, SongLesson>(MAX_CACHED_LESSONS_PER_USER);
const inFlightRequests = new Map<string, Promise<FetchSongLessonResult>>();
let cacheGeneration = 0;

export function clearSongLessonMemoryCache(): void {
  cacheGeneration += 1;
  memoryCache.clear();
  inFlightRequests.clear();
}

export const SongLessonService = {
  async getCachedLesson(
    userId: string | null | undefined,
    songKey: string,
  ): Promise<SongLesson | null> {
    const memKey = `${userId ?? "anon"}::${songKey}`;
    const memHit = memoryCache.get(memKey);
    if (memHit) return memHit;

    const persistedHit = await songLessonLruCache.get(memKey);
    if (persistedHit?.value) {
      memoryCache.set(memKey, persistedHit.value);
      return persistedHit.value;
    }
    return null;
  },

  async fetchSongLesson(
    input: FetchSongLessonInput,
  ): Promise<FetchSongLessonResult> {
    const targetLanguage = input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE;
    const learnerLevel = input.learnerLevel ?? DEFAULT_LEARNER_LEVEL;
    const regenerate = input.regenerate === true;
    const songKey = buildCanonicalSongKey(
      input.trackTitle,
      input.artistName,
      targetLanguage,
    );
    const localCacheKey = `${songKey}::${learnerLevel}`;

    const memKey = `${input.userId ?? "anon"}::${localCacheKey}`;
    if (!regenerate) {
      const memHit = memoryCache.get(memKey);
      if (memHit) {
        return { songKey, lesson: memHit, cached: true };
      }
    }

    const hasLyrics = (input.lyricsLines?.length ?? 0) > 0;
    const inflightKey = `${memKey}::${hasLyrics ? "1" : "0"}::${regenerate ? "regen" : "std"}`;
    const existing = inFlightRequests.get(inflightKey);
    if (existing) {
      return existing;
    }

    const generation = cacheGeneration;
    let settled = false;
    let requestPromise: Promise<FetchSongLessonResult> | null = null;
    requestPromise = (async (): Promise<FetchSongLessonResult> => {
      try {
        // 1. Instant local hit (0 ms, works offline for revisited Learn -> Songs entries)
        if (!regenerate) {
          const localHit = await SongLessonService.getCachedLesson(
            input.userId,
            localCacheKey,
          );
          if (localHit) {
            return { songKey, lesson: localHit, cached: true };
          }
        }

        // 2. Authenticate and call song-lesson Edge Function
        const {
          data: { session },
        } = await supabase.auth.getSession();

        const accessToken = session?.access_token;
        if (!accessToken) {
          throw new Error("Please sign in to open Song Lessons.");
        }

        const payloadBody = JSON.stringify({
          trackTitle: input.trackTitle,
          artistName: input.artistName,
          targetLanguage,
          learnerLevel,
          lyricsLines: input.lyricsLines ?? [],
          ...(regenerate ? { regenerate: true } : {}),
          ...(regenerate && input.avoidKeyWords?.length
            ? { avoidKeyWords: input.avoidKeyWords }
            : {}),
        });

        let data: any = null;
        let lastStatus = 0;
        for (let attempt = 0; attempt < 2; attempt++) {
          const response = await fetchWithTimeout(
            SONG_LESSON_URL,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
              },
              body: payloadBody,
              timeoutMessage: SONG_LESSON_TIMEOUT_MESSAGE,
            },
            SONG_LESSON_FETCH_TIMEOUT_MS,
          );
          lastStatus = response.status;

          try {
            data = await response.json();
          } catch {
            throw new Error(`Song Lesson failed (HTTP ${response.status}).`);
          }

          if (
            attempt === 0 &&
            response.status === 503 &&
            data?.code === "generation_in_progress"
          ) {
            const waitMs = Math.min(
              5_000,
              Math.max(1_000, (Number(data?.retryAfterSec) || 3) * 1000),
            );
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            continue;
          }

          if (data?.code === "encore_required") {
            throw new SongLessonEncoreRequiredError(data?.error);
          }

          if (
            data?.code === "regen_quota_exceeded" ||
            data?.code === "trial_regen_quota_exceeded" ||
            (response.status === 429 && data?.code !== "rate_limit_exceeded")
          ) {
            const isTrialCap =
              data?.code === "trial_regen_quota_exceeded" ||
              Boolean(data?.regenQuota?.isTrial);
            const fallbackMsg = isTrialCap
              ? "To manage available AI resources for everyone, trial fresh lesson generation is temporarily paused. Subscribe to PolyTune Encore for full, unlimited access."
              : "Fresh lesson generation is experiencing high resource demand right now. Please try again a little later.";
            throw new SongLessonRegenQuotaError(
              typeof data?.error === "string" && data.error.trim()
                ? data.error
                : fallbackMsg,
              data?.regenQuota,
              isTrialCap,
            );
          }

          if (
            response.status === 402 ||
            data?.code === "song_lesson_quota_exceeded"
          ) {
            const normalizedError =
              typeof data?.error === "string"
                ? data.error
                    .replace(/Upgrade to Pro/gi, "Unlock PolyTune Encore")
                    .replace(/PolyTune Pro/gi, "PolyTune Encore")
                : "";
            throw new SongLessonQuotaError(
              normalizedError ||
                "You've used today's free Song Lesson & Quiz. Unlock PolyTune Encore for unlimited Song Lessons.",
              data?.quota,
            );
          }

          if (response.status === 422 || data?.code === "lyrics_required") {
            throw new SongLessonLyricsRequiredError(data?.error);
          }

          if (!response.ok || data?.error || !data?.lesson) {
            throw new Error(
              data?.error || `Song Lesson failed (HTTP ${response.status}).`,
            );
          }
          break;
        }

        if (!data?.lesson) {
          throw new Error(
            data?.error || `Song Lesson failed (HTTP ${lastStatus}).`,
          );
        }

        const resolvedKey =
          typeof data.songKey === "string" && data.songKey
            ? data.songKey
            : songKey;
        const resolvedCacheKey = `${resolvedKey}::${learnerLevel}`;
        const lesson = data.lesson as SongLesson;

        const uid = input.userId ?? session.user?.id;
        if (generation === cacheGeneration) {
          const storageKey = `${uid ?? "anon"}::${resolvedCacheKey}`;
          memoryCache.set(storageKey, lesson);
          void songLessonLruCache.set(storageKey, lesson);
        }

        return {
          songKey: resolvedKey,
          lesson,
          cached: Boolean(data.cached),
          regenerated: Boolean(data.regenerated),
          quota: data.quota,
          regenQuota: data.regenQuota,
        };
      } finally {
        settled = true;
        if (
          requestPromise &&
          inFlightRequests.get(inflightKey) === requestPromise
        ) {
          inFlightRequests.delete(inflightKey);
        }
      }
    })();

    if (!settled) {
      inFlightRequests.set(inflightKey, requestPromise);
    }
    return requestPromise;
  },
};
