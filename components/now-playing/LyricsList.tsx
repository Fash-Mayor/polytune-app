import { useEffect, useMemo, useRef } from "react";
import {
  Dimensions,
  ScrollView,
  Text,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { LineKind, LyricLine, LyricsSource } from "../../types/lyrics";
import { findActiveLineIndex } from "../../utils/lyricSync";
import { useTheme } from "../../hooks/useTheme";
import { usePreferences } from "../../hooks/usePreferences";
import {
  LyricLine as LyricLineRow,
  type ResolvedLyricSubLine,
} from "./LyricLine";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

type LyricsListProps = {
  lyricsData: LyricLine[];
  playbackPositionMs: number;
  isRomanized: boolean;
  /** Unique identifier for the current track so cached row layouts reset on
   * track change without being wiped as SSE lines stream in for the same song. */
  trackKey?: string | null;
  /** False for unsynced sources (e.g. lyrics.ovh) - their `timeMs` is just a
   * sort-order index, not a real playback position, so highlighting/
   * auto-scrolling against it would be meaningless (or actively wrong). */
  isSynced?: boolean;
  /** Whether these lyrics came from an external provider or a user upload. */
  lyricsSource?: LyricsSource;
  /** Karaoke Mode: pop/glow the active line. No-ops naturally when unsynced,
   * since there's never a highlighted line to pop/glow without real timing. */
  karaokeMode?: boolean;
};

function resolveLinesForRow(
  line: LyricLine,
  lineLayout: LineKind[],
  isRomanized: boolean,
): ResolvedLyricSubLine[] {
  const hasO = lineLayout.includes("o");
  const result: ResolvedLyricSubLine[] = [];

  for (const kind of lineLayout) {
    let raw = "";
    if (kind === "o") {
      // The Original/Romanise pill toggles the Original slot directly.
      raw = isRomanized ? line.r || line.o : line.o;
    } else if (kind === "r") {
      // Keep the Romanised slot as Romanised when Original is also enabled
      // (so toggling the pill can intentionally show two Romanised lines in
      // their configured Settings positions). If Original is turned off and
      // only Romanised is enabled, let the pill toggle it to Original.
      raw = !hasO && isRomanized ? line.o : line.r || line.o;
    } else if (kind === "tr") {
      raw = line.tr;
    }

    const trimmed = raw?.trim();
    if (trimmed) {
      result.push({ kind, text: trimmed });
    }
  }

  const fallback = line.o?.trim() || line.tr?.trim() || line.r?.trim();
  if (result.length === 0 && fallback) {
    result.push({ kind: lineLayout[0] ?? "o", text: fallback });
  }

  return result;
}

export function LyricsList({
  lyricsData,
  playbackPositionMs,
  isRomanized,
  trackKey = null,
  isSynced = true,
  lyricsSource = "provider",
  karaokeMode = false,
}: LyricsListProps) {
  const { accentColor } = useTheme();
  const { lineLayout } = usePreferences();
  const scrollViewRef = useRef<ScrollView>(null);
  const contentContainerRef = useRef<View>(null);
  const scrollViewHeight = useRef(0);
  const contentHeightRef = useRef(0);
  const lyricLayouts = useRef<Record<number, { y: number; height: number }>>({});
  const rowRefs = useRef<Record<number, View | null>>({});
  const lastScrolledIndex = useRef(-1);
  // Timestamp (ms) until which auto-scroll is paused because the user is
  // dragging/flinging. A time-based lock (instead of a boolean that depends on
  // drag/momentum end events all firing) can never get stuck "on".
  const userScrollLockUntil = useRef(0);
  const userScrollPendingRef = useRef(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const layoutKey = lineLayout.join(",");
  const resetKey = `${trackKey ?? ""}::${layoutKey}`;
  const prevResetKeyRef = useRef(resetKey);

  // Reset cached row measurements synchronously during render ONLY when the
  // track or Settings layout genuinely changes — never inside a mount
  // useEffect, which under React 19 + RN Fabric can run *after* native
  // onLayout has already populated `lyricLayouts.current` and wipe it out.
  if (prevResetKeyRef.current !== resetKey) {
    prevResetKeyRef.current = resetKey;
    lyricLayouts.current = {};
    rowRefs.current = {};
    lastScrolledIndex.current = -1;
    userScrollLockUntil.current = 0;
    userScrollPendingRef.current = false;
  }

  const activeIndex = useMemo(
    () => (isSynced ? findActiveLineIndex(lyricsData, playbackPositionMs) : -1),
    [isSynced, lyricsData, playbackPositionMs],
  );
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const isSyncedRef = useRef(isSynced);
  isSyncedRef.current = isSynced;

  // Prune any stale indices if the list ever shrinks without wiping valid rows.
  useEffect(() => {
    for (const key of Object.keys(lyricLayouts.current)) {
      const idx = Number(key);
      if (idx >= lyricsData.length) {
        delete lyricLayouts.current[idx];
        delete rowRefs.current[idx];
      }
    }
  }, [lyricsData.length]);

  useEffect(() => {
    return () => {
      if (unlockTimerRef.current) {
        clearTimeout(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
    };
  }, []);

  const performScroll = (
    index: number,
    layout: { y: number; height: number },
  ) => {
    const scrollView = scrollViewRef.current;
    if (!scrollView) return;
    if (!isSyncedRef.current || activeIndexRef.current !== index) return;
    if (Date.now() < userScrollLockUntil.current) return;

    const targetOffset =
      scrollViewHeight.current > 0
        ? layout.y + layout.height / 2 - scrollViewHeight.current / 2
        : layout.y - (SCREEN_HEIGHT / 2 - 180);

    lastScrolledIndex.current = index;
    scrollView.scrollTo({
      y: Math.max(0, targetOffset),
      animated: true,
    });
  };

  const scrollToActive = () => {
    const index = activeIndexRef.current;
    if (!isSyncedRef.current || index === -1) return;
    if (Date.now() < userScrollLockUntil.current) return;
    if (lastScrolledIndex.current === index) return;

    const scrollView = scrollViewRef.current;
    if (!scrollView) return;

    const cached = lyricLayouts.current[index];
    if (cached) {
      performScroll(index, cached);
      return;
    }

    // Active fallback: measure the row directly against the content wrapper
    // view so auto-scroll still centers even if onLayout was missed.
    const rowNode = rowRefs.current[index];
    const containerNode = contentContainerRef.current;
    if (
      rowNode &&
      containerNode &&
      typeof rowNode.measureLayout === "function"
    ) {
      rowNode.measureLayout(
        containerNode,
        (_x, y, _width, height) => {
          const measured = { y, height };
          lyricLayouts.current[index] = measured;
          if (
            activeIndexRef.current === index &&
            lastScrolledIndex.current !== index
          ) {
            performScroll(index, measured);
          }
        },
        () => {
          // Ignore transient layout-tree errors while rows are mounting
        },
      );
    }
  };

  useEffect(() => {
    scrollToActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, isSynced, layoutKey, trackKey]);

  const lockForUser = (ms: number, scheduleResume = false) => {
    userScrollLockUntil.current = Date.now() + ms;
    if (unlockTimerRef.current) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    if (scheduleResume) {
      unlockTimerRef.current = setTimeout(() => {
        unlockTimerRef.current = null;
        userScrollPendingRef.current = false;
        lastScrolledIndex.current = -1;
        scrollToActive();
      }, ms + 50);
    }
  };

  return (
    <View className="flex-1">
      {!isSynced ? (
        <View
          pointerEvents="none"
          className="absolute left-0 right-0 z-10 items-center"
          style={{ top: 14 }}
        >
          <View className="flex-row items-center px-3 py-1.5 border rounded-pill border-mine-border bg-mine-card">
            <MaterialCommunityIcons
              name={lyricsSource === "user" ? "account-music-outline" : "sync-off"}
              size={14}
              color={accentColor}
            />
            <Text className="ml-1.5 text-xs font-outfit-semibold text-mine-muted">
              {lyricsSource === "user" ? "User Upload" : "Unsynced Lyrics"}
            </Text>
          </View>
        </View>
      ) : null}
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: 28,
          paddingBottom: SCREEN_HEIGHT / 1.8,
        }}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16} // Maximizes scroll listener interaction responsiveness
        decelerationRate="fast"
        onLayout={(event) => {
          const nextHeight = event.nativeEvent.layout.height;
          if (Math.abs(nextHeight - scrollViewHeight.current) > 1) {
            scrollViewHeight.current = nextHeight;
            lastScrolledIndex.current = -1;
            scrollToActive();
          }
        }}
        onContentSizeChange={(_w, h) => {
          const prevHeight = contentHeightRef.current;
          contentHeightRef.current = h;
          if (h > prevHeight + 1) {
            const index = activeIndexRef.current;
            const layout = index >= 0 ? lyricLayouts.current[index] : undefined;
            if (!layout || lastScrolledIndex.current !== index) {
              scrollToActive();
            } else if (
              scrollViewHeight.current > 0 &&
              prevHeight < layout.y + scrollViewHeight.current / 2
            ) {
              // Re-center once enough content below the active line has arrived.
              lastScrolledIndex.current = -1;
              scrollToActive();
            }
          }
        }}
        onScrollBeginDrag={() => {
          userScrollPendingRef.current = true;
          lockForUser(10_000, true);
        }}
        onScrollEndDrag={() => {
          userScrollPendingRef.current = true;
          lockForUser(2500, true);
        }}
        onMomentumScrollEnd={() => {
          if (!userScrollPendingRef.current) return;
          userScrollPendingRef.current = false;
          lockForUser(1500, true);
        }}
      >
        <View
          ref={contentContainerRef}
          collapsable={false}
          style={{ paddingTop: !isSynced ? 64 : 40 }}
        >
          {lyricsData.map((line, index) => {
            // Unsynced lyrics have no notion of a "current" line: don't dim any
            // line (there's nothing to dim it *against*), but don't accent-color
            // every line either - that's reserved for "this is playing right
            // now", which isn't a claim we can make without real timestamps.
            const isHighlighted = isSynced && index === activeIndex;
            const isDimmed = isSynced && !isHighlighted;
            const lineKey = `${line.timeMs}-${index}-${layoutKey}`;
            const lines = resolveLinesForRow(line, lineLayout, isRomanized);

            return (
              <LyricLineRow
                key={lineKey}
                rowRef={(node) => {
                  if (node) {
                    rowRefs.current[index] = node;
                  } else {
                    delete rowRefs.current[index];
                  }
                }}
                lines={lines}
                isHighlighted={isHighlighted}
                isDimmed={isDimmed}
                karaokeMode={karaokeMode}
                accentColor={accentColor}
                onLayout={(event) => {
                  const { y, height } = event.nativeEvent.layout;
                  const prev = lyricLayouts.current[index];
                  lyricLayouts.current[index] = { y, height };
                  if (index === activeIndexRef.current) {
                    const moved =
                      !prev ||
                      Math.abs(prev.y - y) > 2 ||
                      Math.abs(prev.height - height) > 2;
                    if (moved) {
                      lastScrolledIndex.current = -1;
                    }
                    scrollToActive();
                  }
                }}
              />
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

