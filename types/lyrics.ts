export type LineKind = "o" | "r" | "tr";
export type LyricsSource = "provider" | "user";

export type LyricLine = {
  o: string;
  r: string;
  tr: string;
  timeMs: number;
  source?: LyricsSource;
};

export type LyricsStreamMessage =
  | { item: LyricLine }
  | { items: LyricLine[] }
  | { meta: { synced: boolean; targetLanguage?: string } }
  | { done: true }
  | { error: string; code?: string; retryAfterSec?: number };

