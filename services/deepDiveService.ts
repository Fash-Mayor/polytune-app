import { supabase } from "../utils/supabase";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type { DeepDiveQuota, LyricExplanation } from "../types/learning";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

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
};

export type ExplainLyricResult = {
  explanation: LyricExplanation;
  cached: boolean;
  quota?: DeepDiveQuota;
};

// In-memory session cache so re-opening an already-viewed line is instant (0 ms, 0 network).
const sessionCache = new Map<string, LyricExplanation>();

function buildSessionKey(input: ExplainLyricInput): string {
  const lang = input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE;
  return [
    input.trackTitle.trim().toLowerCase(),
    input.artistName.trim().toLowerCase(),
    input.originalLine.trim().toLowerCase(),
    lang,
  ].join("::");
}

export function clearDeepDiveSessionCache(): void {
  sessionCache.clear();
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
    });

    let data: any = null;
    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(EXPLAIN_LYRIC_URL, {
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
        throw new DeepDiveQuotaError(
          data?.error ||
            "You've used today's 3 free AI Deep Dives. Upgrade to Pro for unlimited breakdowns.",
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
    sessionCache.set(cacheKey, explanation);

    return {
      explanation,
      cached: Boolean(data.cached),
      quota: data.quota,
    };
  },
};
