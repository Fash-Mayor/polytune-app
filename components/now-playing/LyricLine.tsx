import { memo, useCallback, useEffect, useRef } from "react";
import { Pressable, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Animated, {
  useAnimatedStyle,
  withSpring,
} from "react-native-reanimated";
import type { LayoutChangeEvent } from "react-native";
import type { LineKind } from "../../types/lyrics";

export type ResolvedLyricSubLine = {
  kind: LineKind;
  text: string;
};

export type LoopSelectionMode = "idle" | "pickA" | "pickB";

type LyricLineProps = {
  index: number;
  lines: ResolvedLyricSubLine[];
  isHighlighted: boolean;
  isDimmed: boolean;
  isSynced?: boolean;
  karaokeMode: boolean;
  accentColor: string;
  blurTranslations?: boolean;
  isTranslationRevealed?: boolean;
  loopSelectionMode?: LoopSelectionMode;
  isInLoop?: boolean;
  isLoopStart?: boolean;
  isLoopEnd?: boolean;
  onRowLayout: (index: number, event: LayoutChangeEvent) => void;
  onRowRef?: (index: number, node: View | null) => void;
  onToggleReveal?: (index: number) => void;
  onSeekLine?: (index: number) => void;
  onSelectLoopLine?: (index: number) => void;
  onOpenDeepDive?: (index: number) => void;
};

const DOUBLE_TAP_WINDOW_MS = 320;
const SINGLE_TAP_SEEK_DELAY_MS = 260;

const GLOW_PILL_BASE_STYLE = {
  paddingHorizontal: 16,
  paddingVertical: 4,
  marginHorizontal: -16,
  borderRadius: 16,
} as const;

export const LyricLine = memo(function LyricLine({
  index,
  lines,
  isHighlighted,
  isDimmed,
  isSynced = true,
  karaokeMode,
  accentColor,
  blurTranslations = false,
  isTranslationRevealed = false,
  loopSelectionMode = "idle",
  isInLoop = false,
  isLoopStart = false,
  isLoopEnd = false,
  onRowLayout,
  onRowRef,
  onToggleReveal,
  onSeekLine,
  onSelectLoopLine,
  onOpenDeepDive,
}: LyricLineProps) {
  const lastTapAtRef = useRef(0);
  const pendingSeekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingSeek = useCallback(() => {
    if (pendingSeekTimerRef.current) {
      clearTimeout(pendingSeekTimerRef.current);
      pendingSeekTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    clearPendingSeek();
    return clearPendingSeek;
  }, [clearPendingSeek, blurTranslations, isSynced, loopSelectionMode]);

  const handleRef = useCallback(
    (node: View | null) => {
      onRowRef?.(index, node);
    },
    [index, onRowRef],
  );

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onRowLayout(index, event);
    },
    [index, onRowLayout],
  );

  const handlePress = useCallback(() => {
    // 1. Chorus A/B Loop selection mode: instant 0ms tap to pick start/end line.
    if (loopSelectionMode !== "idle") {
      clearPendingSeek();
      lastTapAtRef.current = 0;
      onSelectLoopLine?.(index);
      return;
    }

    // 2. Blur / Tap-to-Reveal study mode: single tap reveals/hides translation.
    if (blurTranslations) {
      clearPendingSeek();
      onToggleReveal?.(index);
      return;
    }

    // 3. Normal mode: double-tap (<= 320ms) opens AI Deep Dive; single-tap waits
    // 260ms before seeking so double-tap never causes an accidental audio jump.
    const now = Date.now();
    if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapAtRef.current = 0;
      clearPendingSeek();
      onOpenDeepDive?.(index);
      return;
    }

    lastTapAtRef.current = now;
    if (isSynced && onSeekLine) {
      clearPendingSeek();
      pendingSeekTimerRef.current = setTimeout(() => {
        pendingSeekTimerRef.current = null;
        onSeekLine(index);
      }, SINGLE_TAP_SEEK_DELAY_MS);
    }
  }, [
    loopSelectionMode,
    blurTranslations,
    isSynced,
    index,
    clearPendingSeek,
    onSelectLoopLine,
    onToggleReveal,
    onOpenDeepDive,
    onSeekLine,
  ]);

  const handleLongPress = useCallback(() => {
    if (loopSelectionMode !== "idle") return;
    if (blurTranslations) {
      clearPendingSeek();
      onOpenDeepDive?.(index);
    }
  }, [loopSelectionMode, blurTranslations, index, clearPendingSeek, onOpenDeepDive]);

  const handleOpenExplain = useCallback(() => {
    clearPendingSeek();
    onOpenDeepDive?.(index);
  }, [index, clearPendingSeek, onOpenDeepDive]);

  // Scale (a transform) instead of fontSize: transforms don't affect layout
  // flow in RN, so the "pop" doesn't shift the cached scroll-target Y
  // positions of the lines below it - fontSize would.
  const popStyle = useAnimatedStyle(
    () => ({
      transform: [
        {
          scale: withSpring(karaokeMode && isHighlighted ? 1.06 : 1, {
            damping: 14,
            stiffness: 180,
          }),
        },
      ],
    }),
    [karaokeMode, isHighlighted],
  );

  // Padding stays constant regardless of highlight state (only the color
  // toggles) so this glow pill never changes the line's box size either -
  // same reasoning as the scale transform above.
  const glowStyle = useAnimatedStyle(
    () => ({
      backgroundColor:
        karaokeMode && isHighlighted
          ? `${accentColor}26`
          : isInLoop
            ? `${accentColor}14`
            : "transparent",
    }),
    [karaokeMode, isHighlighted, isInLoop, accentColor],
  );

  const hasTranslationSubline = lines.some((l) => l.kind === "tr");
  const loopEdgeBadge =
    isLoopStart && isLoopEnd
      ? "LOOP A·B"
      : isLoopStart
        ? "LOOP A"
        : isLoopEnd
          ? "LOOP B"
          : null;

  return (
    <View
      ref={handleRef}
      collapsable={false}
      className="mb-8"
      onLayout={handleLayout}
    >
      <Pressable
        onPress={handlePress}
        onLongPress={handleLongPress}
        delayLongPress={420}
      >
        <Animated.View
          style={[
            GLOW_PILL_BASE_STYLE,
            glowStyle,
            isInLoop
              ? {
                  borderLeftWidth: 3,
                  borderLeftColor: accentColor,
                  paddingLeft: 13,
                }
              : undefined,
          ]}
        >
          <Animated.View style={popStyle}>
            {loopEdgeBadge ? (
              <View
                className="self-start px-2 py-0.5 mb-1 rounded-md"
                style={{ backgroundColor: `${accentColor}28` }}
              >
                <Text
                  className="text-[10px] tracking-wider font-outfit-bold"
                  style={{ color: accentColor }}
                >
                  {loopEdgeBadge}
                </Text>
              </View>
            ) : null}

            {lines.map(({ kind, text }, idx) => {
              const isBlurredTr =
                kind === "tr" && blurTranslations && !isTranslationRevealed;

              if (isBlurredTr) {
                return (
                  <View
                    key={`${kind}-${idx}`}
                    className="flex-row items-center self-start px-3 py-1.5 mt-1.5 border rounded-xl border-mine-border bg-mine-card/80"
                    style={{ opacity: isDimmed ? 0.35 : 0.85 }}
                  >
                    <MaterialCommunityIcons
                      name="eye-off-outline"
                      size={14}
                      color="#A1A1AA"
                    />
                    <Text className="ml-1.5 text-xs font-outfit-medium text-mine-muted">
                      Tap to reveal translation
                    </Text>
                  </View>
                );
              }

              return idx === 0 ? (
                <Text
                  key={`${kind}-${idx}`}
                  className={`text-[25px] font-outfit-semibold leading-9 pb-1 ${
                    isDimmed
                      ? "text-mine-muted"
                      : kind === "r"
                        ? "text-mine-muted"
                        : "text-mine-white"
                  }`}
                  style={{
                    opacity: isDimmed && !isInLoop ? 0.3 : isDimmed ? 0.62 : 1.0,
                    ...(isHighlighted ? { color: accentColor } : {}),
                  }}
                >
                  {text}
                </Text>
              ) : (
                <Text
                  key={`${kind}-${idx}`}
                  className={`mt-1 text-[21px] font-outfit-medium leading-7 pb-1 ${
                    isDimmed || kind === "r"
                      ? "text-mine-muted"
                      : "text-mine-white"
                  }`}
                  style={{
                    opacity: isDimmed && !isInLoop ? 0.3 : isDimmed ? 0.55 : 1.0,
                  }}
                >
                  {text}
                </Text>
              );
            })}

            {blurTranslations &&
            isTranslationRevealed &&
            hasTranslationSubline &&
            onOpenDeepDive &&
            loopSelectionMode === "idle" ? (
              <TouchableOpacity
                onPress={handleOpenExplain}
                activeOpacity={0.75}
                className="flex-row items-center self-start px-3 py-1 mt-2 border rounded-pill"
                style={{
                  borderColor: `${accentColor}88`,
                  backgroundColor: `${accentColor}1E`,
                }}
              >
                <MaterialCommunityIcons
                  name="auto-fix"
                  size={13}
                  color={accentColor}
                />
                <Text
                  className="ml-1 text-xs font-outfit-semibold"
                  style={{ color: accentColor }}
                >
                  Explain
                </Text>
              </TouchableOpacity>
            ) : null}
          </Animated.View>
        </Animated.View>
      </Pressable>
    </View>
  );
});
