import { memo, useEffect } from "react";
import { Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useTheme } from "../../hooks/useTheme";

export type KaraokeCueState =
  | "none"
  | "instrumental"
  | "dot3"
  | "dot2"
  | "dot1";

type KaraokeCountdownPillProps = {
  cue: KaraokeCueState;
  accentColor: string;
};

const CUE_LIT_COUNT: Record<Exclude<KaraokeCueState, "none" | "instrumental">, number> = {
  dot3: 3,
  dot2: 2,
  dot1: 1,
};

export const KaraokeCountdownPill = memo(function KaraokeCountdownPill({
  cue,
  accentColor,
}: KaraokeCountdownPillProps) {
  const { colors } = useTheme();
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    if (cue === "none") {
      cancelAnimation(pulseScale);
      pulseScale.value = 1;
      return;
    }

    pulseScale.value = withSequence(
      withTiming(1.06, { duration: 140, easing: Easing.out(Easing.quad) }),
      withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) }),
    );

    return () => {
      cancelAnimation(pulseScale);
    };
  }, [cue, pulseScale]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  if (cue === "none") {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      className="absolute left-0 right-0 z-10 items-center"
      style={{ top: 12 }}
    >
      <Animated.View
        style={[
          pulseStyle,
          {
            backgroundColor: colors.isLight
              ? "rgba(255, 255, 255, 0.92)"
              : `${colors.card}E6`,
            borderColor: `${accentColor}55`,
          },
        ]}
        className="flex-row items-center gap-2 px-3.5 py-1.5 border rounded-pill"
      >
        {cue === "instrumental" ? (
          <>
            <MaterialCommunityIcons
              name="music-note"
              size={14}
              color={accentColor}
            />
            <Text className="text-xs font-outfit-semibold text-mine-white">
              Instrumental
            </Text>
          </>
        ) : (
          <>
            <View className="flex-row items-center gap-1.5">
              {[0, 1, 2].map((idx) => {
                const isLit = idx < CUE_LIT_COUNT[cue];
                return (
                  <View
                    key={idx}
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: isLit
                        ? accentColor
                        : colors.isLight
                          ? "rgba(20, 20, 22, 0.18)"
                          : "rgba(255, 255, 255, 0.22)",
                    }}
                  />
                );
              })}
            </View>
            <Text className="text-xs font-outfit-semibold text-mine-white">
              Get ready
            </Text>
          </>
        )}
      </Animated.View>
    </View>
  );
});
