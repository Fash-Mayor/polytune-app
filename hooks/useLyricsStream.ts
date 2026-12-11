import { useCallback, useEffect, useRef, useState } from "react";
import EventSource from "react-native-sse";
import { usePostHog } from "posthog-react-native";
import { startLyricsStream, type StreamQuota } from "../services/lyricsStream";
import {
  getOfflineLyrics,
  removeOfflineLyrics,
  saveOfflineLyrics,
} from "../services/offlineLyrics";
import { lyricsLruCache } from "../services/localCache";
import { LyricsUploadService } from "../services/lyricsUploadService";
import { useAuth } from "./useAuth";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type { LyricLine, LyricsSource } from "../types/lyrics";

export const TRACK_SKIP_DEBOUNCE_MS = 1_300;
export const LINE_BATCH_FLUSH_MS = 50;

export type UseLyricsStreamOptions = {
  enabled?: boolean;
};

export function appendLines(
  prev: LyricLine[] | null,
  incoming: LyricLine[],
): LyricLine[] {
  const currentList = prev ?? [];
  if (incoming.length === 0) return currentList;

  const seen = new Set(
    currentList.map((existing) => `${existing.timeMs}\0${existing.o}`),
  );
  const additions: LyricLine[] = [];
  for (const line of incoming) {
    const key = `${line.timeMs}\0${line.o}`;
    if (seen.has(key)) continue;
    seen.add(key);
    additions.push(line);
  }
  if (additions.length === 0) return currentList;
  return [...currentList, ...additions].sort((a, b) => a.timeMs - b.timeMs);
}

function appendLine(prev: LyricLine[] | null, line: LyricLine): LyricLine[] {
  return appendLines(prev, [line]);
}

export function shouldDebounceLyricsFetch(params: {
  wasEnabled: boolean;
  previousTrackKey: string | null;
  nextTrackKey: string | null;
  isManualRefetch: boolean;
}): boolean {
  const { wasEnabled, previousTrackKey, nextTrackKey, isManualRefetch } = params;
  if (isManualRefetch) return false;
  if (!wasEnabled) return false;
  if (!previousTrackKey || !nextTrackKey) return false;
  return previousTrackKey !== nextTrackKey;
}

export function createLineBatcher(
  onFlush: (batch: LyricLine[]) => void,
  flushMs = LINE_BATCH_FLUSH_MS,
) {
  let buffer: LyricLine[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const flush = () => {
    clearTimer();
    if (buffer.length === 0) return;
    const batch = buffer;
    buffer = [];
    onFlush(batch);
  };

  const push = (lines: LyricLine[], immediate = false) => {
    if (lines.length === 0) return;
    buffer.push(...lines);
    if (immediate) {
      flush();
      return;
    }
    if (timer === null) {
      timer = setTimeout(() => {
        timer = null;
        flush();
      }, flushMs);
    }
  };

  const clear = () => {
    clearTimer();
    buffer = [];
  };

  return { push, flush, clear };
}

export function useLyricsStream(
  title: string | undefined,
  artist: string | undefined,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
  options: UseLyricsStreamOptions = {},
) {
  const enabled = options.enabled ?? true;
  const [lyricsData, setLyricsData] = useState<LyricLine[] | null>(null);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [isSynced, setIsSynced] = useState(true);
  const [lyricsSource, setLyricsSource] = useState<LyricsSource>("provider");
  const isUserUploadRef = useRef(false);
  const [quota, setQuota] = useState<StreamQuota | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [isOfflineSaved, setIsOfflineSaved] = useState(false);
  const [lyricsError, setLyricsError] = useState<string | null>(null);
  const [refetchToken, setRefetchToken] = useState(0);
  const activeEventSource = useRef<EventSource | null>(null);
  const loadedStreamKeyRef = useRef<string | null>(null);
  const prevEnabledRef = useRef<boolean>(false);
  const prevTrackKeyRef = useRef<string | null>(null);
  const prevRefetchTokenRef = useRef<number>(0);
  const posthog = usePostHog();
  const { session } = useAuth();
  const accessToken = session?.access_token;

  const trackKey = title && artist ? `${title}::${artist}` : null;
  const streamKey = trackKey ? `${trackKey}::${targetLanguage}` : null;

  const closeStream = useCallback(() => {
    activeEventSource.current?.close();
    activeEventSource.current = null;
  }, []);

  // Refetch always hits the network (a manual "resync" is exactly the case
  // where a stale downloaded copy shouldn't be trusted) - the offline
  // lookup below is skipped for exactly the one effect run this triggers.
  const bypassOfflineOnce = useRef(false);
  const refetch = useCallback(() => {
    bypassOfflineOnce.current = true;
    setRefetchToken((token) => token + 1);
  }, []);

  useEffect(() => {
    const wasEnabled = prevEnabledRef.current;
    const previousTrackKey = prevTrackKeyRef.current;
    const isManualRefetch = refetchToken !== prevRefetchTokenRef.current;
    prevEnabledRef.current = enabled;
    prevTrackKeyRef.current = trackKey;
    prevRefetchTokenRef.current = refetchToken;

    closeStream();
    if (!title || !artist || !trackKey || !streamKey) {
      loadedStreamKeyRef.current = null;
      setLyricsData(null);
      setFetchingLyrics(false);
      setQuotaExceeded(false);
      setLyricsError(null);
      setIsOfflineSaved(false);
      return;
    }

    if (!enabled) {
      setFetchingLyrics(false);
      if (loadedStreamKeyRef.current !== streamKey) {
        loadedStreamKeyRef.current = null;
        setLyricsData(null);
        setQuotaExceeded(false);
        setLyricsError(null);
        setIsOfflineSaved(false);
      }
      return;
    }

    if (!isManualRefetch && loadedStreamKeyRef.current === streamKey) {
      setFetchingLyrics(false);
      return;
    }

    loadedStreamKeyRef.current = null;
    setFetchingLyrics(true);
    setLyricsData([]);
    setQuotaExceeded(false);
    setLyricsError(null);
    setIsOfflineSaved(false);
    // Reset to the safe default until the server tells us otherwise - the
    // server always sends `meta` before the first `item`, so in practice
    // this only matters for the brief window before the stream connects.
    setIsSynced(true);
    setLyricsSource("provider");
    isUserUploadRef.current = false;

    const skipOffline = bypassOfflineOnce.current;
    bypassOfflineOnce.current = false;
    const debounceMs = shouldDebounceLyricsFetch({
      wasEnabled,
      previousTrackKey,
      nextTrackKey: trackKey,
      isManualRefetch,
    })
      ? TRACK_SKIP_DEBOUNCE_MS
      : 0;

    let cancelled = false;
    let busyRetries = 0;
    let receivedAnyLine = false;
    let streamSynced = true;
    let streamCollectedLines: LyricLine[] = [];
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const batcher = createLineBatcher((batch) => {
      if (cancelled) return;
      receivedAnyLine = true;
      streamCollectedLines = appendLines(streamCollectedLines, batch);
      setFetchingLyrics(false);
      if (
        !isUserUploadRef.current &&
        batch.some((line) => line.source === "user")
      ) {
        isUserUploadRef.current = true;
        setLyricsSource("user");
      }
      setLyricsData((prev) => appendLines(prev, batch));
    });

    (async () => {
      // Downloaded-for-offline track (Step 5 Encore hook):
      // zero network requests, works with no session token at all.
      if (!skipOffline) {
        const offline = await getOfflineLyrics(trackKey, targetLanguage);
        if (cancelled) return;
        if (offline) {
          loadedStreamKeyRef.current = streamKey;
          setLyricsData(offline.lyricsData);
          setIsSynced(offline.isSynced);
          setLyricsSource(offline.lyricsSource ?? "provider");
          setIsOfflineSaved(true);
          setFetchingLyrics(false);
          return;
        }

        // Automatic 7-day persisted LRU cache (saves repeat-play Supabase egress
        // across all users while leaving @offline_lyrics_ exclusive to Encore).
        const lruHit = await lyricsLruCache.get(streamKey);
        if (cancelled) return;
        if (lruHit?.value?.lyricsData?.length) {
          loadedStreamKeyRef.current = streamKey;
          const cachedSource = lruHit.value.lyricsSource ?? "provider";
          isUserUploadRef.current = cachedSource === "user";
          setLyricsData(lruHit.value.lyricsData);
          setIsSynced(lruHit.value.isSynced);
          setLyricsSource(cachedSource);
          setIsOfflineSaved(false);
          setFetchingLyrics(false);
          if (cachedSource === "user" && accessToken) {
            LyricsUploadService.recheckProvidersInBackground(
              title,
              artist,
              accessToken,
            );
          }
          return;
        }
      }

      // The whole app is gated behind sign-in (app/_layout.tsx's Gate), so
      // there should always be a session here - but a token can be
      // mid-refresh, so guard rather than send a request the server will
      // just 401 on.
      if (!accessToken) {
        setFetchingLyrics(false);
        return;
      }

      const connectStream = (isRetry: boolean) => {
        if (cancelled) return;
        closeStream();

        activeEventSource.current = startLyricsStream(
          title,
          artist,
          accessToken,
          targetLanguage,
          {
            onLine: (line) => {
              if (cancelled) return;
              batcher.push([line], false);
            },
            onLines: (lines) => {
              if (cancelled) return;
              batcher.push(lines, true);
            },
            onMeta: (meta) => {
              if (cancelled) return;
              streamSynced = meta.synced;
              setIsSynced(meta.synced);
              if (meta.quota) setQuota(meta.quota);
            },
            onDone: () => {
              if (cancelled) return;
              batcher.flush();
              if (receivedAnyLine && streamCollectedLines.length > 0) {
                loadedStreamKeyRef.current = streamKey;
                void lyricsLruCache.set(streamKey, {
                  lyricsData: streamCollectedLines,
                  isSynced: streamSynced,
                  lyricsSource: isUserUploadRef.current ? "user" : "provider",
                });
              }
              setFetchingLyrics(false);
              if (isUserUploadRef.current) {
                LyricsUploadService.recheckProvidersInBackground(
                  title,
                  artist,
                  accessToken,
                );
              }
            },
            onError: (message, code, retryAfterSec) => {
              if (cancelled) return;
              if (code === "track_busy_retry" && busyRetries < 1) {
                busyRetries += 1;
                streamCollectedLines = [];
                receivedAnyLine = false;
                batcher.clear();
                closeStream();
                const waitMs = Math.min(
                  5_000,
                  Math.max(1_000, (retryAfterSec ?? 3) * 1000),
                );
                retryTimer = setTimeout(() => {
                  retryTimer = null;
                  connectStream(true);
                }, waitMs);
                return;
              }
              batcher.flush();
              setFetchingLyrics(false);
              setLyricsError(message);
              if (code === "quota_exceeded") {
                setQuotaExceeded(true);
                posthog?.capture("Paywall_Hit", {
                  artist,
                  targetLanguage,
                  reason: "quota_exceeded",
                });
              }
            },
          },
        );

        if (!isRetry) {
          posthog?.capture("Lyrics_Stream_Started", { artist, targetLanguage });
        }
      };

      if (debounceMs > 0) {
        debounceTimer = setTimeout(() => {
          debounceTimer = null;
          connectStream(false);
        }, debounceMs);
      } else {
        connectStream(false);
      }
    })();

    return () => {
      cancelled = true;
      batcher.clear();
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      closeStream();
    };
  }, [
    enabled,
    title,
    artist,
    trackKey,
    streamKey,
    targetLanguage,
    accessToken,
    refetchToken,
    closeStream,
    posthog,
  ]);

  const toggleOffline = useCallback(async () => {
    if (!trackKey) return;
    if (isOfflineSaved) {
      await removeOfflineLyrics(trackKey, targetLanguage);
      setIsOfflineSaved(false);
      return;
    }
    if (!lyricsData || lyricsData.length === 0) return;
    await saveOfflineLyrics(
      trackKey,
      { lyricsData, isSynced, lyricsSource, targetLanguage },
      targetLanguage,
    );
    setIsOfflineSaved(true);
  }, [trackKey, targetLanguage, isOfflineSaved, lyricsData, isSynced, lyricsSource]);

  return {
    lyricsData,
    fetchingLyrics,
    isSynced,
    lyricsSource,
    quota,
    quotaExceeded,
    lyricsError,
    isOfflineSaved,
    toggleOffline,
    refetch,
  };
}
