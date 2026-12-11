import { supabase } from "../utils/supabase";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { LruCache } from "../utils/lruCache";
import {
  DEEP_DIVE_LRU_MAX_ENTRIES,
  deepDiveLruCache,
} from "./localCache";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type {
  DeepDiveQuota,
  LearnerLevel,
  LyricExplanation,
} from "../types/learning";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

const DEEP_DIVE_FETCH_TIMEOUT_MS = 25_000;
const MAX_SESSION_DEEP_DIVES = DEEP_DIVE_LRU_MAX_ENTRIES;
const DEEP_DIVE_TIMEOUT_MESSAGE =
  "AI Deep Dive timed out. Please check your connection and try again.";

function resolveExplainLyricUrl(): string {
  if (SUPABASE_FUNCTION_URL.includes("/fetch-lyrics")) {
    return SUPABASE_FUNCTION_URL.replace("/fetch-lyrics", "/explain-lyric");
  }
  const base = SUPABASE_URL.replace(/\/+$/, "");
  return `${base}/functions/v1/explain-lyric`;
}

const EXPLAIN_LYRIC_URL = resolveExplainLyricUrl();

export class DeepDiveQuotaError extends Error {
  quota?: DeepDiveQuota;

  constructor(message: string, quota?: DeepDiveQuota) {
    super(message);
    this.name = "DeepDiveQuotaError";
    this.quota = quota;
  }
}

export type ExplainLyricInput = {
  trackTitle: string;
  artistName: string;
  originalLine: string;
  romanisedLine?: string;
  translatedLine?: string;
  previousLine?: string;
  nextLine?: string;
  targetLanguage?: TargetLanguageCode;
  learnerLevel?: LearnerLevel;
};

export type ExplainLyricResult = {
  explanation: LyricExplanation;
  cached: boolean;
  quota?: DeepDiveQuota;
};

// Bounded in-memory LRU session cache so re-opening an already-viewed line is instant (0 ms, 0 network).
const sessionCache = new LruCache<string, LyricExplanation>(
  MAX_SESSION_DEEP_DIVES,
);
const inFlightRequests = new Map<string, Promise<ExplainLyricResult>>();
let cacheGeneration = 0;

function buildSessionKey(input: ExplainLyricInput): string {
  const lang = input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE;
  const level = input.learnerLevel ?? "beginner";
  return [
    input.trackTitle.trim().toLowerCase(),
    input.artistName.trim().toLowerCase(),
    input.originalLine.trim().toLowerCase(),
    lang,
    level,
  ].join("::");
}

export function clearDeepDiveSessionCache(): void {
  cacheGeneration += 1;
  sessionCache.clear();
  inFlightRequests.clear();
}

function normalizeExplanation(raw: any): LyricExplanation {
  return {
    phoneticVersion:
      typeof raw?.phoneticVersion === "number" ? raw.phoneticVersion : 1,
    sourceLanguage:
      typeof raw?.sourceLanguage === "string" ? raw.sourceLanguage.trim() : "",
    linePhonetic:
      typeof raw?.linePhonetic === "string" ? raw.linePhonetic.trim() : "",
    lineIpa: typeof raw?.lineIpa === "string" ? raw.lineIpa.trim() : "",
    naturalTranslation: String(raw?.naturalTranslation ?? "").trim(),
    literalMeaning: String(raw?.literalMeaning ?? "").trim(),
    grammarNote: String(raw?.grammarNote ?? "").trim(),
    tokens: Array.isArray(raw?.tokens)
      ? raw.tokens.map((tok: any) => ({
          surface: String(tok?.surface ?? "").trim(),
          lemma: String(tok?.lemma ?? tok?.surface ?? "").trim(),
          reading: String(tok?.reading ?? "").trim(),
          phonetic: String(tok?.phonetic ?? "").trim(),
          ipa: String(tok?.ipa ?? "").trim(),
          partOfSpeech: String(tok?.partOfSpeech ?? "").trim(),
          meaning: String(tok?.meaning ?? "").trim(),
          isKeyVocab: Boolean(tok?.isKeyVocab),
        }))
      : [],
    examples: Array.isArray(raw?.examples)
      ? raw.examples.map((ex: any) => ({
          sentence: String(ex?.sentence ?? "").trim(),
          reading: String(ex?.reading ?? "").trim(),
          phonetic: String(ex?.phonetic ?? "").trim(),
          ipa: String(ex?.ipa ?? "").trim(),
          translation: String(ex?.translation ?? "").trim(),
        }))
      : [],
  };
}

export const DeepDiveService = {
  getCachedInSession(input: ExplainLyricInput): LyricExplanation | null {
    return sessionCache.get(buildSessionKey(input)) ?? null;
  },

  async explainLyric(input: ExplainLyricInput): Promise<ExplainLyricResult> {
    const cacheKey = buildSessionKey(input);
    const localHit = sessionCache.get(cacheKey);
    if (localHit) {
      return { explanation: localHit, cached: true };
    }

    const existing = inFlightRequests.get(cacheKey);
    if (existing) {
      return existing;
    }

    const generation = cacheGeneration;
    let settled = false;
    let requestPromise: Promise<ExplainLyricResult> | null = null;
    requestPromise = (async (): Promise<ExplainLyricResult> => {
      try {
        const persistedHit = await deepDiveLruCache.get(cacheKey);
        if (persistedHit?.value) {
          if (generation === cacheGeneration) {
            sessionCache.set(cacheKey, persistedHit.value);
          }
          return { explanation: persistedHit.value, cached: true };
        }

        const {
          data: { session },
        } = await supabase.auth.getSession();

        const accessToken = session?.access_token;
        if (!accessToken) {
          throw new Error("Please sign in to use AI Deep Dive.");
        }

        const payloadBody = JSON.stringify({
          trackTitle: input.trackTitle,
          artistName: input.artistName,
          originalLine: input.originalLine,
          romanisedLine: input.romanisedLine ?? "",
          translatedLine: input.translatedLine ?? "",
          previousLine: input.previousLine ?? "",
          nextLine: input.nextLine ?? "",
          targetLanguage: input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE,
          ...(input.learnerLevel ? { learnerLevel: input.learnerLevel } : {}),
        });

        let data: any = null;
        let lastStatus = 0;
        for (let attempt = 0; attempt < 2; attempt++) {
          const response = await fetchWithTimeout(
            EXPLAIN_LYRIC_URL,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                apikey: SUPABASE_ANON_KEY,
                Authorization: `Bearer ${accessToken}`,
              },
              body: payloadBody,
              timeoutMessage: DEEP_DIVE_TIMEOUT_MESSAGE,
            },
            DEEP_DIVE_FETCH_TIMEOUT_MS,
          );
          lastStatus = response.status;

          try {
            data = await response.json();
          } catch {
            throw new Error(`AI Deep Dive failed (HTTP ${response.status}).`);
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
            data?.code === "deep_dive_quota_exceeded"
          ) {
            const normalizedError =
              typeof data?.error === "string"
                ? data.error
                    .replace(/Upgrade to Pro/gi, "Unlock PolyTune Encore")
                    .replace(/PolyTune Pro/gi, "PolyTune Encore")
                : "";
            throw new DeepDiveQuotaError(
              normalizedError ||
                "You've used today's 2 free AI Deep Dives. Unlock PolyTune Encore for unlimited breakdowns.",
              data?.quota,
            );
          }

          if (!response.ok || data?.error || !data?.explanation) {
            throw new Error(
              data?.error || `AI Deep Dive failed (HTTP ${response.status}).`,
            );
          }
          break;
        }

        if (!data?.explanation) {
          throw new Error(
            data?.error || `AI Deep Dive failed (HTTP ${lastStatus}).`,
          );
        }

        const explanation = normalizeExplanation(data.explanation);
        if (generation === cacheGeneration) {
          sessionCache.set(cacheKey, explanation);
          void deepDiveLruCache.set(cacheKey, explanation);
        }

        return {
          explanation,
          cached: Boolean(data.cached),
          quota: data.quota,
        };
      } finally {
        settled = true;
        if (requestPromise && inFlightRequests.get(cacheKey) === requestPromise) {
          inFlightRequests.delete(cacheKey);
        }
      }
    })();

    if (!settled) {
      inFlightRequests.set(cacheKey, requestPromise);
    }
    return requestPromise;
  },
};
