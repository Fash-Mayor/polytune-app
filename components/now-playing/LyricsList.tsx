import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Dimensions,
  type LayoutChangeEvent,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { LineKind, LyricLine, LyricsSource } from "../../types/lyrics";
import type { StudyMode } from "../../types/learning";
import type { LoopRange } from "../../utils/loopController";
import { findActiveLineIndex } from "../../utils/lyricSync";
import { buildSmartClozeForLine } from "../../utils/smartCloze";
import { useTheme } from "../../hooks/useTheme";
import { usePreferences } from "../../hooks/usePreferences";
import {
  KaraokeCountdownPill,
  type KaraokeCueState,
} from "./KaraokeCountdownPill";
import {
  LyricLine as LyricLineRow,
  type KaraokeProximity,
  type KaraokeSweepConfig,
  type LoopSelectionMode,
  type ResolvedLyricSubLine,
} from "./LyricLine";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

type LyricsListProps = {
  lyricsData: LyricLine[];
  playbackPositionMs: number;
  isRomanized: boolean;
  /** Whether the media session is actively playing. When paused, user scrolls
   * are never snapped back to the highlighted line until playback resumes or
   * the user seeks to a different line. */
  isPlaying?: boolean;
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
  /** Active progressive study mode (Learn / Blur / Smart Cloze / Immersion). */
  studyMode?: StudyMode;
  /** User's saved vocab terms (prioritized first in Smart Cloze mode). */
  vocabTermsForCloze?: readonly string[];
  /** Current song's unlocked Song Lesson key words (tier 2 in Smart Cloze mode). */
  lessonTermsForCloze?: readonly string[];
  /** One-time dismissible hint teaching the Tap-to-Seek & AI Deep Dive gestures. */
  showDeepDiveHint?: boolean;
  onDismissDeepDiveHint?: () => void;
  onSeekLine?: (index: number) => void;
  /** Incremented on every manual seek / loop restart to immediately re-center. */
  seekVersion?: number;
  loopSelectionMode?: LoopSelectionMode;
  loopRange?: LoopRange | null;
  loopAnchorIndex?: number | null;
  onSelectLoopLine?: (index: number) => void;
  shareSelectionMode?: boolean;
  shareSelectedIndices?: readonly number[];
  onToggleShareLine?: (index: number) => void;
  onOpenDeepDive?: (index: number) => void;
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
  isPlaying = true,
  trackKey = null,
  isSynced = true,
  lyricsSource = "provider",
  karaokeMode = false,
  studyMode = "learn",
  vocabTermsForCloze = [],
  lessonTermsForCloze = [],
  showDeepDiveHint = false,
  onDismissDeepDiveHint,
  onSeekLine,
  seekVersion = 0,
  loopSelectionMode = "idle",
  loopRange = null,
  loopAnchorIndex = null,
  onSelectLoopLine,
  shareSelectionMode = false,
  shareSelectedIndices = [],
  onToggleShareLine,
  onOpenDeepDive,
}: LyricsListProps) {
  const { accentColor, rawAccentColor, colors } = useTheme();
  const effectiveAccentColor = karaokeMode ? rawAccentColor : accentColor;
  const effectiveOnAccentColor = karaokeMode ? "#121212" : colors.onAccent;
  const { lineLayout } = usePreferences();
  const [revealedMap, setRevealedMap] = useState<Record<number, boolean>>({});
  const [selectedLineIndex, setSelectedLineIndex] = useState<number | null>(
    null,
  );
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
  const isUserDraggingRef = useRef(false);
  const userScrollPendingRef = useRef(false);
  // Set when the user manually scrolls away while paused so nothing snaps them
  // back until playback resumes or they seek to a different line.
  const userScrolledWhilePausedRef = useRef(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const layoutKey = lineLayout.join(",");
  const resetKey = `${trackKey ?? ""}::${layoutKey}::${karaokeMode ? "k1" : "k0"}`;
  const prevResetKeyRef = useRef(resetKey);
  const playbackPositionRef = useRef(playbackPositionMs);
  playbackPositionRef.current = playbackPositionMs;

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
    isUserDraggingRef.current = false;
    userScrollPendingRef.current = false;
    userScrolledWhilePausedRef.current = false;
  }

  const activeIndex = useMemo(
    () => (isSynced ? findActiveLineIndex(lyricsData, playbackPositionMs) : -1),
    [isSynced, lyricsData, playbackPositionMs],
  );
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;
  const prevActiveIndexRef = useRef(activeIndex);
  const isSyncedRef = useRef(isSynced);
  isSyncedRef.current = isSynced;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const prevIsPlayingRef = useRef(isPlaying);
  const shareSelectionModeRef = useRef(shareSelectionMode);
  shareSelectionModeRef.current = shareSelectionMode;

  const clearUnlockTimer = useCallback(() => {
    if (unlockTimerRef.current) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  }, []);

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
      clearUnlockTimer();
    };
  }, [resetKey, clearUnlockTimer]);

  const prevTrackKeyForScrollRef = useRef(trackKey);
  useEffect(() => {
    if (prevTrackKeyForScrollRef.current !== trackKey) {
      prevTrackKeyForScrollRef.current = trackKey;
      scrollViewRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [trackKey]);

  const isAutoScrollBlocked = useCallback(() => {
    if (shareSelectionModeRef.current) return true;
    const now = Date.now();
    if (now < userScrollLockUntil.current) return true;
    if (!isPlayingRef.current && userScrolledWhilePausedRef.current) return true;
    return false;
  }, []);

  const performScroll = useCallback(
    (index: number, layout: { y: number; height: number }) => {
      const scrollView = scrollViewRef.current;
      if (!scrollView) return;
      if (!isSyncedRef.current || activeIndexRef.current !== index) return;
      if (isAutoScrollBlocked()) return;

      const targetOffset =
        scrollViewHeight.current > 0
          ? layout.y + layout.height / 2 - scrollViewHeight.current / 2
          : layout.y - (SCREEN_HEIGHT / 2 - 180);

      lastScrolledIndex.current = index;
      scrollView.scrollTo({
        y: Math.max(0, targetOffset),
        animated: true,
      });
    },
    [isAutoScrollBlocked],
  );

  const scrollToActive = useCallback(() => {
    const index = activeIndexRef.current;
    if (!isSyncedRef.current || index === -1) return;
    if (isAutoScrollBlocked()) return;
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
  }, [isAutoScrollBlocked, performScroll]);

  useEffect(() => {
    const activeChanged = prevActiveIndexRef.current !== activeIndex;
    prevActiveIndexRef.current = activeIndex;

    // If the user externally sought to a different lyric while paused, allow
    // centering on the new timestamped line (unless they are mid-drag).
    if (activeChanged && !isUserDraggingRef.current) {
      userScrolledWhilePausedRef.current = false;
    }

    scrollToActive();
  }, [activeIndex, isSynced, layoutKey, trackKey, karaokeMode, scrollToActive]);

  // Manual Tap-to-Seek or Loop Restart A should center immediately even if a
  // brief drag lock or pause-scroll lock was active.
  useEffect(() => {
    if (seekVersion <= 0) return;
    clearUnlockTimer();
    userScrollLockUntil.current = 0;
    userScrollPendingRef.current = false;
    userScrolledWhilePausedRef.current = false;
    lastScrolledIndex.current = -1;
    scrollToActive();
  }, [seekVersion, clearUnlockTimer, scrollToActive]);

  useEffect(() => {
    const wasPlaying = prevIsPlayingRef.current;
    prevIsPlayingRef.current = isPlaying;

    if (wasPlaying && !isPlaying) {
      // User paused while peeking away from the current line: keep them where
      // they scrolled instead of letting a pending resume timer snap them back.
      if (
        isUserDraggingRef.current ||
        userScrollPendingRef.current ||
        Date.now() < userScrollLockUntil.current ||
        unlockTimerRef.current !== null
      ) {
        clearUnlockTimer();
        userScrolledWhilePausedRef.current = true;
        userScrollLockUntil.current = 0;
        userScrollPendingRef.current = false;
      }
      return;
    }

    if (!wasPlaying && isPlaying && userScrolledWhilePausedRef.current) {
      // Playback resumed after browsing while paused: re-center smoothly once
      // the user isn't actively dragging.
      userScrolledWhilePausedRef.current = false;
      if (!isUserDraggingRef.current) {
        clearUnlockTimer();
        userScrollLockUntil.current = 0;
        lastScrolledIndex.current = -1;
        scrollToActive();
      }
    }
  }, [isPlaying, clearUnlockTimer, scrollToActive]);

  const lockForUser = useCallback(
    (ms: number, scheduleResume = false) => {
      userScrollLockUntil.current = Date.now() + ms;
      clearUnlockTimer();
      if (scheduleResume && isPlayingRef.current) {
        unlockTimerRef.current = setTimeout(() => {
          unlockTimerRef.current = null;
          userScrollPendingRef.current = false;
          if (!isPlayingRef.current || isUserDraggingRef.current) return;
          lastScrolledIndex.current = -1;
          scrollToActive();
        }, ms + 50);
      }
    },
    [clearUnlockTimer, scrollToActive],
  );

  const handleRowRef = useCallback((index: number, node: View | null) => {
    if (node) {
      rowRefs.current[index] = node;
    } else {
      delete rowRefs.current[index];
    }
  }, []);

  const handleRowLayout = useCallback(
    (index: number, event: LayoutChangeEvent) => {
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
    },
    [scrollToActive],
  );

  useEffect(() => {
    setRevealedMap({});
  }, [resetKey, studyMode]);

  useEffect(() => {
    setSelectedLineIndex(null);
  }, [resetKey, studyMode, shareSelectionMode, loopSelectionMode]);

  useEffect(() => {
    if (isSynced) {
      setSelectedLineIndex(null);
    }
  }, [activeIndex, isSynced]);

  const handleToggleReveal = useCallback((index: number) => {
    setRevealedMap((prev) => ({ ...prev, [index]: !prev[index] }));
  }, []);

  const handleSelectLine = useCallback(
    (index: number) => {
      if (isSynced) {
        setSelectedLineIndex(index);
      } else {
        setSelectedLineIndex((prev) => (prev === index ? null : index));
      }
    },
    [isSynced],
  );

  // Resolve display sub-lines only when lyrics or layout settings actually
  // change — never on every 100ms playback position tick.
  const resolvedRows = useMemo(
    () =>
      lyricsData.map((line) =>
        resolveLinesForRow(line, lineLayout, isRomanized),
      ),
    [lyricsData, lineLayout, isRomanized],
  );

  // Memoize Smart Cloze line segments once per song/vocab/lesson change (never on ticks).
  const smartClozeRows = useMemo(() => {
    if (studyMode !== "cloze") return null;
    return lyricsData.map((line) =>
      buildSmartClozeForLine(line.o ?? "", {
        vocabTerms: vocabTermsForCloze,
        lessonTerms: lessonTermsForCloze,
      }).segments,
    );
  }, [studyMode, lyricsData, vocabTermsForCloze, lessonTermsForCloze]);

  const shareOrderMap = useMemo(() => {
    const map = new Map<number, number>();
    shareSelectedIndices.forEach((lineIdx, pos) => {
      map.set(lineIdx, pos + 1);
    });
    return map;
  }, [shareSelectedIndices]);

  const karaokeCue: KaraokeCueState = useMemo(() => {
    if (
      !karaokeMode ||
      !isSynced ||
      !isPlaying ||
      shareSelectionMode ||
      lyricsData.length === 0
    ) {
      return "none";
    }

    if (activeIndex === -1) {
      const msUntilFirst = lyricsData[0]!.timeMs - playbackPositionMs;
      if (msUntilFirst > 4_500) return "instrumental";
      if (msUntilFirst > 3_000) return "dot3";
      if (msUntilFirst > 1_800) return "dot2";
      if (msUntilFirst > 400) return "dot1";
      return "none";
    }

    if (activeIndex >= 0 && activeIndex + 1 < lyricsData.length) {
      const gapMs =
        lyricsData[activeIndex + 1]!.timeMs - lyricsData[activeIndex]!.timeMs;
      const msUntilNext =
        lyricsData[activeIndex + 1]!.timeMs - playbackPositionMs;
      if (gapMs >= 8_000 && msUntilNext <= 4_200 && msUntilNext > 400) {
        if (msUntilNext > 2_800) return "dot3";
        if (msUntilNext > 1_600) return "dot2";
        return "dot1";
      }
    }

    return "none";
  }, [
    karaokeMode,
    isSynced,
    isPlaying,
    shareSelectionMode,
    lyricsData,
    activeIndex,
    playbackPositionMs,
  ]);

  // Memoize the rendered row elements keyed on `activeIndex` (not
  // `playbackPositionMs`) so 100ms/250ms position ticks do zero row work
  // between lyric transitions, and React.memo on LyricLine updates only the
  // rows whose highlight/proximity actually flipped.
  const renderedRows = useMemo(
    () =>
      lyricsData.map((line, index) => {
        // Unsynced lyrics have no notion of a "current" line: don't dim any
        // line (there's nothing to dim it *against*), but don't accent-color
        // every line either - that's reserved for "this is playing right
        // now", which isn't a claim we can make without real timestamps.
        const isHighlighted = isSynced && index === activeIndex;
        const isDimmed = isSynced && !isHighlighted;
        const lineKey = `${line.timeMs}-${index}-${layoutKey}`;
        const isInLoop =
          loopRange !== null
            ? index >= loopRange.startIndex && index <= loopRange.endIndex
            : loopAnchorIndex !== null && index === loopAnchorIndex;
        const isLoopStart =
          loopRange !== null
            ? index === loopRange.startIndex
            : loopAnchorIndex !== null && index === loopAnchorIndex;
        const isLoopEnd = loopRange !== null && index === loopRange.endIndex;
        const shareOrder = shareOrderMap.get(index) ?? null;

        const karaokeProximity: KaraokeProximity = isHighlighted
          ? "active"
          : index === activeIndex + 1
            ? "next"
            : index < activeIndex
              ? "past"
              : "upcoming";

        let karaokeSweep: KaraokeSweepConfig | null = null;
        if (karaokeMode && isSynced && isHighlighted && !shareSelectionMode) {
          const lineStart = line.timeMs;
          const nextStart = lyricsData[index + 1]?.timeMs;
          const rawDuration =
            nextStart != null ? nextStart - lineStart : 4_500;
          const durationMs = Math.max(600, Math.min(12_000, rawDuration));
          const elapsed = Math.max(0, playbackPositionRef.current - lineStart);
          const initialProgress = Math.max(
            0,
            Math.min(1, elapsed / durationMs),
          );
          const remainingMs = Math.max(
            0,
            Math.round(durationMs * (1 - initialProgress)),
          );
          karaokeSweep = {
            initialProgress,
            remainingMs,
            isPlaying,
            sweepKey: `${trackKey ?? ""}::${index}::${seekVersion}::${isPlaying ? 1 : 0}`,
          };
        }

        return (
          <LyricLineRow
            key={lineKey}
            index={index}
            onRowRef={handleRowRef}
            lines={resolvedRows[index]!}
            isHighlighted={isHighlighted}
            isDimmed={isDimmed}
            isSynced={isSynced}
            karaokeMode={karaokeMode}
            karaokeProximity={karaokeProximity}
            karaokeSweep={karaokeSweep}
            accentColor={effectiveAccentColor}
            onAccentColor={effectiveOnAccentColor}
            studyMode={studyMode}
            isLineRevealed={Boolean(revealedMap[index])}
            isLineSelected={selectedLineIndex === index}
            clozeSegments={smartClozeRows ? smartClozeRows[index] : undefined}
            loopSelectionMode={loopSelectionMode}
            isInLoop={isInLoop}
            isLoopStart={isLoopStart}
            isLoopEnd={isLoopEnd}
            shareSelectionMode={shareSelectionMode}
            isShareSelected={shareOrder !== null}
            shareSelectionOrder={shareOrder}
            onToggleReveal={handleToggleReveal}
            onSelectLine={handleSelectLine}
            onSeekLine={onSeekLine}
            onSelectLoopLine={onSelectLoopLine}
            onToggleShareLine={onToggleShareLine}
            onOpenDeepDive={onOpenDeepDive}
            onRowLayout={handleRowLayout}
          />
        );
      }),
    [
      lyricsData,
      resolvedRows,
      smartClozeRows,
      activeIndex,
      isSynced,
      isPlaying,
      seekVersion,
      trackKey,
      layoutKey,
      karaokeMode,
      effectiveAccentColor,
      effectiveOnAccentColor,
      studyMode,
      revealedMap,
      selectedLineIndex,
      loopSelectionMode,
      loopRange,
      loopAnchorIndex,
      shareSelectionMode,
      shareOrderMap,
      handleToggleReveal,
      handleSelectLine,
      onSeekLine,
      onSelectLoopLine,
      onToggleShareLine,
      onOpenDeepDive,
      handleRowRef,
      handleRowLayout,
    ],
  );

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
      ) : (
        <KaraokeCountdownPill
          cue={karaokeCue}
          accentColor={effectiveAccentColor}
        />
      )}
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1 }}
        contentContainerStyle={{
          paddingHorizontal: karaokeMode && !shareSelectionMode ? 14 : 28,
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
          isUserDraggingRef.current = true;
          userScrollPendingRef.current = true;
          if (!isPlayingRef.current) {
            userScrolledWhilePausedRef.current = true;
          }
          // Hold off auto-scroll while the user's finger is down without
          // scheduling a snap-back mid-drag.
          lockForUser(60_000, false);
        }}
        onScrollEndDrag={() => {
          isUserDraggingRef.current = false;
          if (isPlayingRef.current) {
            userScrollPendingRef.current = true;
            lockForUser(2500, true);
          } else {
            userScrolledWhilePausedRef.current = true;
            userScrollPendingRef.current = false;
            userScrollLockUntil.current = 0;
            clearUnlockTimer();
          }
        }}
        onMomentumScrollEnd={() => {
          if (!userScrollPendingRef.current) return;
          isUserDraggingRef.current = false;
          userScrollPendingRef.current = false;
          if (isPlayingRef.current) {
            lockForUser(1500, true);
          } else {
            userScrolledWhilePausedRef.current = true;
            userScrollLockUntil.current = 0;
            clearUnlockTimer();
          }
        }}
      >
        <View
          ref={contentContainerRef}
          collapsable={false}
          style={{ paddingTop: !isSynced ? 64 : 40 }}
        >
          {showDeepDiveHint ? (
            <View className="flex-row items-center justify-between px-3.5 py-2.5 mb-6 border rounded-2xl border-mine-border bg-mine-card/90">
              <View className="flex-row items-center flex-1 pr-2">
                <MaterialCommunityIcons
                  name="auto-fix"
                  size={15}
                  color={accentColor}
                />
                <Text className="ml-2 text-xs font-sans text-mine-muted">
                  {studyMode === "blur"
                    ? "Tap a line to reveal translation • Tap ✦ or long-press for AI Deep Dive"
                    : studyMode === "cloze"
                      ? "Smart Cloze active — tap a line to reveal hidden words • Tap ✦ or long-press for Deep Dive"
                      : studyMode === "immersion"
                        ? "Immersion active — tap any line to peek • Tap ✦ or long-press for AI Deep Dive"
                        : isSynced
                          ? "Tap any line to seek • Tap ✦ or long-press for AI Deep Dive"
                          : "Tap a line to select • Tap ✦ or long-press for AI Deep Dive"}
                </Text>
              </View>
              {onDismissDeepDiveHint ? (
                <TouchableOpacity
                  onPress={onDismissDeepDiveHint}
                  hitSlop={10}
                  accessibilityLabel="Dismiss tip"
                >
                  <MaterialCommunityIcons
                    name="close"
                    size={16}
                    color="#71717A"
                  />
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
          {renderedRows}
        </View>
      </ScrollView>
    </View>
  );
}

