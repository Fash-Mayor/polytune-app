import {
  AudioQuality,
  IOSOutputFormat,
  type RecordingOptions,
} from "expo-audio";
import { File } from "expo-file-system";
import { supabase } from "../utils/supabase";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type {
  PronunciationQuota,
  PronunciationScoreResult,
} from "../types/learning";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ?? "";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const MAX_RECORDING_MS = 12_000;
export const MIN_RECORDING_MS = 600;
export const MAX_AUDIO_BASE64_CHARS = 260_000;

const PRONUNCIATION_FETCH_TIMEOUT_MS = 32_000;
const PRONUNCIATION_TIMEOUT_MESSAGE =
  "Pronunciation check timed out. Please check your connection and try again.";

/**
 * Compact mono voice AAC preset (~4 KB/sec -> ~48 KB for max 12s clip).
 * Fast upload, crystal-clear speech for Gemini multimodal scoring.
 */
export const VOICE_RECORDING_OPTIONS: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  android: {
    outputFormat: "mpeg4",
    audioEncoder: "aac",
  },
  ios: {
    outputFormat: IOSOutputFormat.MPEG4AAC,
    audioQuality: AudioQuality.MEDIUM,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {
    mimeType: "audio/webm",
    bitsPerSecond: 32_000,
  },
};

function resolveScorePronunciationUrl(): string {
  if (SUPABASE_FUNCTION_URL.includes("/fetch-lyrics")) {
    return SUPABASE_FUNCTION_URL.replace("/fetch-lyrics", "/score-pronunciation");
  }
  const base = SUPABASE_URL.replace(/\/+$/, "");
  return `${base}/functions/v1/score-pronunciation`;
}

const SCORE_PRONUNCIATION_URL = resolveScorePronunciationUrl();

export class PronunciationQuotaError extends Error {
  quota?: PronunciationQuota;
  isProCap: boolean;
  isTrialCap: boolean;
  encoreRequired: boolean;

  constructor(
    message: string,
    quota?: PronunciationQuota,
    options?: {
      isProCap?: boolean;
      isTrialCap?: boolean;
      encoreRequired?: boolean;
    },
  ) {
    super(message);
    this.name = "PronunciationQuotaError";
    this.quota = quota;
    this.isProCap = Boolean(options?.isProCap);
    this.isTrialCap = Boolean(options?.isTrialCap);
    this.encoreRequired = Boolean(options?.encoreRequired);
  }
}

export async function readAudioAsBase64AndCleanup(uri: string): Promise<string> {
  const file = new File(uri);
  try {
    return await file.base64();
  } finally {
    try {
      if (file.exists) {
        file.delete();
      }
    } catch {
      // Ignore cleanup errors for transient cache clips.
    }
  }
}

export type ScorePronunciationInput = {
  expectedText: string;
  romanisedText?: string;
  sourceLanguage?: string | null;
  targetLanguage?: TargetLanguageCode;
  audioBase64: string;
  mimeType?: string;
  durationMs?: number;
};

export type ScorePronunciationResponse = {
  result: PronunciationScoreResult;
  quota?: PronunciationQuota;
};

export const PronunciationService = {
  async scoreAudio(
    input: ScorePronunciationInput,
  ): Promise<ScorePronunciationResponse> {
    if (input.audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
      throw new Error(
        "Audio clip exceeds the 12-second size limit. Please record a shorter clip.",
      );
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    const accessToken = session?.access_token;
    if (!accessToken) {
      throw new Error("Please sign in to use AI Pronunciation Check.");
    }

    const response = await fetchWithTimeout(
      SCORE_PRONUNCIATION_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          expectedText: input.expectedText,
          romanisedText: input.romanisedText ?? "",
          sourceLanguage: input.sourceLanguage ?? "",
          targetLanguage: input.targetLanguage ?? DEFAULT_TARGET_LANGUAGE,
          audioBase64: input.audioBase64,
          mimeType: input.mimeType ?? "audio/mp4",
          durationMs: input.durationMs ?? 0,
        }),
        timeoutMessage: PRONUNCIATION_TIMEOUT_MESSAGE,
      },
      PRONUNCIATION_FETCH_TIMEOUT_MS,
    );

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      throw new Error(`Pronunciation check failed (HTTP ${response.status}).`);
    }

    if (
      response.status === 402 ||
      data?.code === "pronunciation_encore_required" ||
      data?.code === "pronunciation_trial_cap_reached" ||
      data?.code === "pronunciation_quota_exceeded" ||
      data?.code === "pronunciation_pro_cap_reached"
    ) {
      const isProCap = data?.code === "pronunciation_pro_cap_reached";
      const isTrialCap = data?.code === "pronunciation_trial_cap_reached";
      const encoreRequired = data?.code === "pronunciation_encore_required";
      const mappedMessage = encoreRequired
        ? "AI Pronunciation Coach is a PolyTune Encore perk. Unlock Encore for unlimited AI speaking feedback."
        : isTrialCap
          ? "To manage available AI resources for everyone, trial speaking checks are temporarily paused. Subscribe to PolyTune Encore for full, unlimited access."
          : isProCap
            ? "AI Pronunciation Coach is experiencing high resource demand right now. Please try again a little later."
            : typeof data?.error === "string" && data.error.trim()
              ? data.error
                  .replace(/Upgrade to Pro/gi, "Unlock PolyTune Encore")
                  .replace(/\bPro pronunciation checks\b/gi, "Encore pronunciation checks")
                  .replace(/PolyTune Pro/gi, "PolyTune Encore")
              : "AI Pronunciation Coach is a PolyTune Encore perk. Unlock Encore for unlimited AI speaking feedback.";
      throw new PronunciationQuotaError(
        mappedMessage,
        data?.quota,
        { isProCap, isTrialCap, encoreRequired },
      );
    }

    if (!response.ok || data?.error || !data?.result) {
      throw new Error(
        data?.error || `Pronunciation check failed (HTTP ${response.status}).`,
      );
    }

    return {
      result: data.result as PronunciationScoreResult,
      quota: data.quota,
    };
  },
};
