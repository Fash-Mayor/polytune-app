import type { LyricLine } from "../types/lyrics";

export const DEFAULT_LOOP_SEEK_COOLDOWN_MS = 850;
export const MIN_LOOP_SPAN_MS = 1_500;
export const LOOP_END_PREROLL_MS = 120;
export const LAST_LINE_LOOP_DURATION_MS = 6_000;

export type LoopRange = {
  startIndex: number;
  endIndex: number;
  startMs: number;
  endMs: number;
};

/**
 * Computes normalized A-B loop boundaries from two lyric line indices.
 * - Auto-swaps if `indexB < indexA`.
 * - Supports 1-line repeat when `indexA === indexB`.
 * - Uses `nextLine.timeMs - 120ms` when a following line exists (so playback
 *   doesn't bleed into the next line) or `+6000ms` on the final line.
 * - Guarantees at least `MIN_LOOP_SPAN_MS` so rapid timestamps never spin-loop.
 */
export function computeLoopRange(
  lyricsData: readonly LyricLine[] | null | undefined,
  indexA: number,
  indexB: number,
): LoopRange | null {
  if (!lyricsData || lyricsData.length === 0) return null;
  if (
    !Number.isInteger(indexA) ||
    !Number.isInteger(indexB) ||
    indexA < 0 ||
    indexB < 0 ||
    indexA >= lyricsData.length ||
    indexB >= lyricsData.length
  ) {
    return null;
  }

  const startIndex = Math.min(indexA, indexB);
  const endIndex = Math.max(indexA, indexB);
  const startLine = lyricsData[startIndex];
  const endLine = lyricsData[endIndex];
  if (!startLine || !endLine) return null;

  const startMs = Math.max(0, startLine.timeMs);
  const endLineMs = Math.max(startMs, endLine.timeMs);
  const nextLine =
    endIndex + 1 < lyricsData.length ? lyricsData[endIndex + 1] : null;

  const rawEndMs = nextLine
    ? nextLine.timeMs - LOOP_END_PREROLL_MS
    : endLineMs + LAST_LINE_LOOP_DURATION_MS;

  const endMs = Math.max(
    startMs + MIN_LOOP_SPAN_MS,
    endLineMs + 350,
    rawEndMs,
  );

  return {
    startIndex,
    endIndex,
    startMs,
    endMs,
  };
}

export type LoopWrapCheckParams = {
  loop: LoopRange | null;
  isPlaying: boolean;
  playbackPositionMs: number;
  lastSeekAtMs: number;
  nowMs: number;
  cooldownMs?: number;
};

/**
 * Pure guard deciding whether the Chorus A/B Loop should wrap back to `startMs`.
 * Enforces an 850ms seek cooldown so Spotify/YTM MediaSession latency never
 * triggers double-seek stutter.
 */
export function shouldTriggerLoopWrap(params: LoopWrapCheckParams): boolean {
  if (!params.loop || !params.isPlaying) return false;
  const cooldown = params.cooldownMs ?? DEFAULT_LOOP_SEEK_COOLDOWN_MS;
  if (params.nowMs - params.lastSeekAtMs < cooldown) return false;
  return params.playbackPositionMs >= params.loop.endMs;
}
