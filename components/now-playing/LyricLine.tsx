import { Text, View } from "react-native";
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
  lines: ResolvedLyricSubLine[];
  isHighlighted: boolean;
  isDimmed: boolean;
  karaokeMode: boolean;
  accentColor: string;
  onLayout: (event: LayoutChangeEvent) => void;
  rowRef?: (node: View | null) => void;
};

const GLOW_PILL_BASE_STYLE = {
  paddingHorizontal: 16,
  paddingVertical: 4,
  marginHorizontal: -16,
  borderRadius: 16,
} as const;

export function LyricLine({
  lines,
  isHighlighted,
  isDimmed,
  karaokeMode,
  accentColor,
  onLayout,
  rowRef,
}: LyricLineProps) {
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
    [karaokeMode, isHighlighted, accentColor],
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

  return (
    <View
      ref={rowRef}
      collapsable={false}
      className="mb-8"
      onLayout={onLayout}
    >
      <Animated.View style={[GLOW_PILL_BASE_STYLE, glowStyle]}>
        <Animated.View style={popStyle}>
          {lines.map(({ kind, text }, idx) =>
            idx === 0 ? (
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
                  isDimmed || kind === "r" ? "text-mine-muted" : "text-mine-white"
                }`}
                style={{ opacity: isDimmed ? 0.3 : 1.0 }}
              >
                {text}
              </Text>
            ),
          )}
        </Animated.View>
      </Animated.View>
    </View>
  );
}

