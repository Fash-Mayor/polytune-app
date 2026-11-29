import { memo, useCallback, useRef } from "react";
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

type LyricLineProps = {
  index: number;
  lines: ResolvedLyricSubLine[];
  isHighlighted: boolean;
  isDimmed: boolean;
  karaokeMode: boolean;
  accentColor: string;
  blurTranslations?: boolean;
  isTranslationRevealed?: boolean;
  onRowLayout: (index: number, event: LayoutChangeEvent) => void;
  onRowRef?: (index: number, node: View | null) => void;
  onToggleReveal?: (index: number) => void;
  onOpenDeepDive?: (index: number) => void;
};

const DOUBLE_TAP_WINDOW_MS = 320;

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
  karaokeMode,
  accentColor,
  blurTranslations = false,
  isTranslationRevealed = false,
  onRowLayout,
  onRowRef,
  onToggleReveal,
  onOpenDeepDive,
}: LyricLineProps) {
  const lastTapAtRef = useRef(0);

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
    if (blurTranslations) {
      onToggleReveal?.(index);
      return;
    }
    const now = Date.now();
    if (now - lastTapAtRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapAtRef.current = 0;
      onOpenDeepDive?.(index);
    } else {
      lastTapAtRef.current = now;
    }
  }, [blurTranslations, index, onToggleReveal, onOpenDeepDive]);

  const handleLongPress = useCallback(() => {
    if (blurTranslations) {
      onOpenDeepDive?.(index);
    }
  }, [blurTranslations, index, onOpenDeepDive]);

  const handleOpenExplain = useCallback(() => {
    onOpenDeepDive?.(index);
  }, [index, onOpenDeepDive]);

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
        karaokeMode && isHighlighted ? `${accentColor}26` : "transparent",
    }),
    [karaokeMode, isHighlighted, accentColor],
  );

  const hasTranslationSubline = lines.some((l) => l.kind === "tr");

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
        <Animated.View style={[GLOW_PILL_BASE_STYLE, glowStyle]}>
          <Animated.View style={popStyle}>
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
                    opacity: isDimmed ? 0.3 : 1.0,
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
                  style={{ opacity: isDimmed ? 0.3 : 1.0 }}
                >
                  {text}
                </Text>
              );
            })}

            {blurTranslations &&
            isTranslationRevealed &&
            hasTranslationSubline &&
            onOpenDeepDive ? (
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

