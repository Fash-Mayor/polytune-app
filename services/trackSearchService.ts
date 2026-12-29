import { fetchWithTimeout } from "../utils/fetchWithTimeout";

export type TrackSuggestion = {
  title: string;
  artist: string;
  albumName: string | null;
  durationSec: number | null;
  hasSynced: boolean;
};

type LrclibRawEntry = {
  trackName?: unknown;
  artistName?: unknown;
  albumName?: unknown;
  duration?: unknown;
  instrumental?: unknown;
  syncedLyrics?: unknown;
  plainLyrics?: unknown;
};

const LRCLIB_SEARCH_URL = "https://lrclib.net/api/search";
const LRCLIB_TIMEOUT_MS = 5_000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

const searchCache = new Map<
  string,
  { items: TrackSuggestion[]; fetchedAt: number }
>();

function normalizeKeyPart(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

export function normalizeAndDedupeLrclibResults(
  raw: unknown,
  maxResults = 6,
): TrackSuggestion[] {
  if (!Array.isArray(raw)) return [];

  const deduped = new Map<string, TrackSuggestion>();

  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as LrclibRawEntry;
    if (entry.instrumental === true) continue;

    const title = typeof entry.trackName === "string" ? entry.trackName.trim() : "";
    const artist =
      typeof entry.artistName === "string" ? entry.artistName.trim() : "";
    if (!title || !artist) continue;

    const hasSynced =
      typeof entry.syncedLyrics === "string" &&
      entry.syncedLyrics.trim().length > 0;
    const hasPlain =
      typeof entry.plainLyrics === "string" &&
      entry.plainLyrics.trim().length > 0;
    if (!hasSynced && !hasPlain) continue;

    const albumName =
      typeof entry.albumName === "string" && entry.albumName.trim()
        ? entry.albumName.trim()
        : null;
    const durationSec =
      typeof entry.duration === "number" &&
      Number.isFinite(entry.duration) &&
      entry.duration > 0
        ? Math.round(entry.duration)
        : null;

    const key = `${normalizeKeyPart(title)}::${normalizeKeyPart(artist)}`;
    const existing = deduped.get(key);
    if (existing) {
      existing.hasSynced = existing.hasSynced || hasSynced;
      if (!existing.albumName && albumName) {
        existing.albumName = albumName;
      }
      if (existing.durationSec === null && durationSec !== null) {
        existing.durationSec = durationSec;
      }
      continue;
    }

    deduped.set(key, {
      title,
      artist,
      albumName,
      durationSec,
      hasSynced,
    });
  }

  return Array.from(deduped.values()).slice(0, Math.max(1, maxResults));
}

export function formatSuggestionDuration(
  durationSec: number | null,
): string | null {
  if (
    typeof durationSec !== "number" ||
    !Number.isFinite(durationSec) ||
    durationSec <= 0
  ) {
    return null;
  }
  const totalSeconds = Math.round(durationSec);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export async function searchLrclibTracks(
  query: string,
  signal?: AbortSignal,
): Promise<TrackSuggestion[]> {
  const trimmed = query.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2) return [];

  const cacheKey = trimmed.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.items;
  }

  try {
    const res = await fetchWithTimeout(
      `${LRCLIB_SEARCH_URL}?q=${encodeURIComponent(trimmed)}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "PolyTune/1.0 (https://polytune.app)",
        },
        signal,
      },
      LRCLIB_TIMEOUT_MS,
    );

    if (!res.ok) return [];

    const data: unknown = await res.json();
    const items = normalizeAndDedupeLrclibResults(data, 6);

    if (searchCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey !== undefined) {
        searchCache.delete(oldestKey);
      }
    }
    searchCache.set(cacheKey, { items, fetchedAt: Date.now() });

    return items;
  } catch (err: any) {
    if (signal?.aborted || err?.name === "AbortError") {
      return [];
    }
    return [];
  }
}
