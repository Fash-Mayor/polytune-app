import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../utils/supabase";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import { buildCanonicalSongKey } from "../utils/songMastery";
import type { SongLesson, SongLessonQuota } from "../types/learning";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

const MAX_CACHED_LESSONS_PER_USER = 40;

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

export type FetchSongLessonInput = {
  userId?: string | null;
  trackTitle: string;
  artistName: string;
  targetLanguage?: TargetLanguageCode;
  lyricsLines?: string[];
};

export type FetchSongLessonResult = {
  songKey: string;
  lesson: SongLesson;
  cached: boolean;
  quota?: SongLessonQuota;
};

type StoredLessonCacheEntry = {
  lesson: SongLesson;
  savedAt: number;
};

const memoryCache = new Map<string, SongLesson>();

function lessonCacheStorageKey(userId: string): string {
  return `@polytune:song_lessons_cache:${userId}`;
}

export function clearSongLessonMemoryCache(): void {
  memoryCache.clear();
}

async function readUserLessonMap(
  userId: string,
): Promise<Record<string, StoredLessonCacheEntry>> {
  try {
    const raw = await AsyncStorage.getItem(lessonCacheStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, StoredLessonCacheEntry>;
    }
    return {};
  } catch (e) {
    console.warn("[SONG-LESSON] Failed to read local lesson cache:", e);
    return {};
  }
}

async function persistLessonToUserCache(
  userId: string,
  songKey: string,
  lesson: SongLesson,
): Promise<void> {
  try {
    const map = await readUserLessonMap(userId);
    map[songKey] = { lesson, savedAt: Date.now() };

    const entries = Object.entries(map).sort(
      (a, b) => (b[1]?.savedAt ?? 0) - (a[1]?.savedAt ?? 0),
    );
    const trimmed = Object.fromEntries(
      entries.slice(0, MAX_CACHED_LESSONS_PER_USER),
    );

    await AsyncStorage.setItem(
      lessonCacheStorageKey(userId),
      JSON.stringify(trimmed),
    );
  } catch (e) {
    console.warn("[SONG-LESSON] Failed to persist local lesson cache:", e);
  }
}

export const SongLessonService = {
  async getCachedLesson(
    userId: string | null | undefined,
    songKey: string,
  ): Promise<SongLesson | null> {
    const memKey = `${userId ?? "anon"}::${songKey}`;
    const memHit = memoryCache.get(memKey);
    if (memHit) return memHit;

    if (!userId) return null;
    const map = await readUserLessonMap(userId);
    const entry = map[songKey];
    if (entry?.lesson) {
      memoryCache.set(memKey, entry.lesson);
      return entry.lesson;
    }
    return null;
  },

  async fetchSongLesson(
    input: FetchSongLessonInput,
  ): Promise<FetchSongLessonResult> {
    const targetLanguage = input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE;
    const songKey = buildCanonicalSongKey(
      input.trackTitle,
      input.artistName,
      targetLanguage,
    );

    // 1. Instant local hit (0 ms, works offline for revisited Learn -> Songs entries)
    const localHit = await this.getCachedLesson(input.userId, songKey);
    if (localHit) {
      return { songKey, lesson: localHit, cached: true };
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
      lyricsLines: input.lyricsLines ?? [],
    });

    let data: any = null;
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(SONG_LESSON_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: payloadBody,
      });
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

      if (
        response.status === 402 ||
        data?.code === "song_lesson_quota_exceeded"
      ) {
        throw new SongLessonQuotaError(
          data?.error ||
            "You've used today's free Song Lesson & Quiz. Upgrade to Pro for unlimited Song Lessons.",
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
      typeof data.songKey === "string" && data.songKey ? data.songKey : songKey;
    const lesson = data.lesson as SongLesson;

    const uid = input.userId ?? session.user?.id;
    memoryCache.set(`${uid ?? "anon"}::${resolvedKey}`, lesson);
    if (uid) {
      void persistLessonToUserCache(uid, resolvedKey, lesson);
    }

    return {
      songKey: resolvedKey,
      lesson,
      cached: Boolean(data.cached),
      quota: data.quota,
    };
  },
};
