import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type { LyricLine, LyricsSource } from "../types/lyrics";

// Step 5's premium hook, per Reads/me.md's sketch: lyrics/romanizations are
// tiny strings, so a downloaded track is just its JSON payload sitting in
// AsyncStorage under `@offline_lyrics_{trackKey}` (for English, preserving
// existing downloads) or `@offline_lyrics_{trackKey}::{targetLanguage}` for
// other target languages - no filesystem access, no complex sync.
const KEY_PREFIX = "@offline_lyrics_";

export type OfflineLyricsPayload = {
  lyricsData: LyricLine[];
  isSynced: boolean;
  lyricsSource?: LyricsSource;
  targetLanguage?: TargetLanguageCode;
};

export function offlineLyricsStorageKey(
  trackKey: string,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
): string {
  return targetLanguage === DEFAULT_TARGET_LANGUAGE
    ? `${KEY_PREFIX}${trackKey}`
    : `${KEY_PREFIX}${trackKey}::${targetLanguage}`;
}

export async function saveOfflineLyrics(
  trackKey: string,
  payload: OfflineLyricsPayload,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
): Promise<void> {
  await AsyncStorage.setItem(
    offlineLyricsStorageKey(trackKey, targetLanguage),
    JSON.stringify({ ...payload, targetLanguage }),
  );
}

export async function getOfflineLyrics(
  trackKey: string,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
): Promise<OfflineLyricsPayload | null> {
  try {
    const raw = await AsyncStorage.getItem(
      offlineLyricsStorageKey(trackKey, targetLanguage),
    );
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.lyricsData)) return null;
    const inferredSource: LyricsSource =
      parsed.lyricsSource === "user" ||
      parsed.lyricsData.some((line: LyricLine) => line?.source === "user")
        ? "user"
        : "provider";
    return {
      lyricsData: parsed.lyricsData,
      isSynced: parsed.isSynced !== false,
      lyricsSource: inferredSource,
      targetLanguage: parsed.targetLanguage ?? targetLanguage,
    };
  } catch (e) {
    console.warn("[OFFLINE LYRICS] Failed to read/parse stored lyrics:", e);
    return null;
  }
}

export async function removeOfflineLyrics(
  trackKey: string,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
): Promise<void> {
  await AsyncStorage.removeItem(
    offlineLyricsStorageKey(trackKey, targetLanguage),
  );
}

export async function isOfflineLyricsSaved(
  trackKey: string,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
): Promise<boolean> {
  const raw = await AsyncStorage.getItem(
    offlineLyricsStorageKey(trackKey, targetLanguage),
  );
  return raw != null;
}
