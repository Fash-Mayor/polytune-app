import { useCallback, useEffect, useRef, useState } from "react";
import EventSource from "react-native-sse";
import { usePostHog } from "posthog-react-native";
import { startLyricsStream, type StreamQuota } from "../services/lyricsStream";
import {
  getOfflineLyrics,
  removeOfflineLyrics,
  saveOfflineLyrics,
} from "../services/offlineLyrics";
import { LyricsUploadService } from "../services/lyricsUploadService";
import { useAuth } from "./useAuth";
import {
  DEFAULT_TARGET_LANGUAGE,
  type TargetLanguageCode,
} from "../constants/languages";
import type { LyricLine, LyricsSource } from "../types/lyrics";

function appendLines(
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

export function useLyricsStream(
  title: string | undefined,
  artist: string | undefined,
  targetLanguage: TargetLanguageCode = DEFAULT_TARGET_LANGUAGE,
) {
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
  const posthog = usePostHog();
  const { session } = useAuth();
  const accessToken = session?.access_token;

  const trackKey = title && artist ? `${title}::${artist}` : null;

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
    closeStream();
    if (!title || !artist || !trackKey) {
      setLyricsData(null);
      setFetchingLyrics(false);
      setQuotaExceeded(false);
      setLyricsError(null);
      setIsOfflineSaved(false);
      return;
    }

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
    let cancelled = false;
    let busyRetries = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    (async () => {
      // Downloaded-for-offline track (Step 5 premium hook, Reads/me.md):
      // zero network requests, works with no session token at all.
      if (!skipOffline) {
        const offline = await getOfflineLyrics(trackKey, targetLanguage);
        if (cancelled) return;
        if (offline) {
          setLyricsData(offline.lyricsData);
          setIsSynced(offline.isSynced);
          setLyricsSource(offline.lyricsSource ?? "provider");
          setIsOfflineSaved(true);
          setFetchingLyrics(false);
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
              setFetchingLyrics(false);
              if (line.source === "user" && !isUserUploadRef.current) {
                isUserUploadRef.current = true;
                setLyricsSource("user");
              }
              setLyricsData((prev) => appendLine(prev, line));
            },
            onLines: (lines) => {
              if (cancelled) return;
              setFetchingLyrics(false);
              if (
                !isUserUploadRef.current &&
                lines.some((line) => line.source === "user")
              ) {
                isUserUploadRef.current = true;
                setLyricsSource("user");
              }
              setLyricsData((prev) => appendLines(prev, lines));
            },
            onMeta: (meta) => {
              if (cancelled) return;
              setIsSynced(meta.synced);
              if (meta.quota) setQuota(meta.quota);
            },
            onDone: () => {
              if (cancelled) return;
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

      connectStream(false);
    })();

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      closeStream();
    };
  }, [
    title,
    artist,
    trackKey,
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
