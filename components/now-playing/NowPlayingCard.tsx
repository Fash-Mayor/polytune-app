import { Image, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { isValidAlbumArtUri, PLACEHOLDER_ART } from "../../utils/albumArt";
import { formatMs } from "../../utils/formatTime";
import type { CurrentTrack } from "../../types/media";
import { useTheme } from "../../hooks/useTheme";

type NowPlayingCardProps = {
  track: CurrentTrack | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  onTogglePlayback: () => void;
  onSkipNext?: () => void;
  onSkipPrevious?: () => void;
  artSize: number;
  padding: number;
  playButtonSize: number;
  isCompact: boolean;
};

export function NowPlayingCard({
  track,
  isPlaying,
  positionMs,
  durationMs,
  onTogglePlayback,
  onSkipNext,
  onSkipPrevious,
  artSize,
  padding,
  playButtonSize,
  isCompact,
}: NowPlayingCardProps) {
  const hasArt = isValidAlbumArtUri(track?.albumArt);
  const progress = durationMs > 0 ? Math.min(positionMs / durationMs, 1) : 0;
  const { accentColor, colors } = useTheme();
  const sideBtnSize = isCompact ? 42 : 48;

  return (
    <View className="w-full px-4">
      {/* Frameless Hero Album Art & Track Metadata */}
      <View className="items-center">
        <View
          style={{
            width: artSize,
            height: artSize,
            borderRadius: 24,
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.isLight
              ? "rgba(20,20,22,0.08)"
              : "rgba(255,255,255,0.08)",
            shadowColor: "#000000",
            shadowOpacity: 0.45,
            shadowRadius: 20,
            shadowOffset: { width: 0, height: 10 },
            elevation: 10,
            overflow: "hidden",
          }}
        >
          <Image
            key={
              track
                ? `${track.title ?? "unknown"}::${track.artist ?? "unknown"}::${track.albumArt ?? "none"}`
                : "placeholder-art"
            }
            source={hasArt && track ? { uri: track.albumArt } : PLACEHOLDER_ART}
            style={{ width: "100%", height: "100%" }}
            resizeMode="cover"
          />
        </View>

        <Text
          className="font-outfit-bold text-center text-mine-white"
          style={{
            marginTop: isCompact ? 14 : 20,
            fontSize: isCompact ? 21 : 25,
            lineHeight: isCompact ? 26 : 31,
            paddingHorizontal: 8,
          }}
          numberOfLines={2}
        >
          {track?.title ?? "No track detected"}
        </Text>
        <Text
          className="mt-1 font-outfit-medium text-center text-mine-muted"
          style={{
            fontSize: isCompact ? 13 : 15,
            paddingHorizontal: 12,
          }}
          numberOfLines={1}
        >
          {track?.artist ?? "Play music on your phone"}
        </Text>
      </View>

      {/* Dedicated Compact Controls Card */}
      <View
        className="w-full border bg-mine-surface border-mine-border/80"
        style={{
          marginTop: isCompact ? 14 : 22,
          borderRadius: 26,
          paddingHorizontal: Math.max(padding, isCompact ? 16 : 20),
          paddingVertical: isCompact ? 14 : 20,
        }}
      >
        <View
          className="w-full h-1.5 overflow-hidden rounded-full"
          style={{
            backgroundColor: colors.isLight
              ? "rgba(20,20,22,0.10)"
              : "rgba(255,255,255,0.12)",
          }}
        >
          <View
            className="h-full rounded-full"
            style={{
              width: `${progress * 100}%`,
              backgroundColor: accentColor,
            }}
          />
        </View>

        <View className="flex-row justify-between w-full mt-2">
          <Text
            className="text-xs font-outfit-medium text-mine-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {formatMs(positionMs)}
          </Text>
          <Text
            className="text-xs font-outfit-medium text-mine-muted"
            style={{ fontVariant: ["tabular-nums"] }}
          >
            {formatMs(durationMs)}
          </Text>
        </View>

        <View
          className="flex-row items-center justify-center"
          style={{
            marginTop: isCompact ? 14 : 20,
            gap: isCompact ? 20 : 26,
          }}
        >
          <TouchableOpacity
            onPress={onSkipPrevious}
            disabled={!track || !onSkipPrevious}
            activeOpacity={0.78}
            className="items-center justify-center"
            style={{
              width: sideBtnSize,
              height: sideBtnSize,
              borderRadius: sideBtnSize / 2,
              backgroundColor: colors.isLight
                ? "rgba(20,20,22,0.08)"
                : "rgba(255,255,255,0.08)",
              opacity: track ? 1 : 0.4,
            }}
            accessibilityLabel="Previous track"
          >
            <MaterialCommunityIcons
              name="skip-previous"
              size={isCompact ? 20 : 22}
              color={colors.text}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onTogglePlayback}
            disabled={!track}
            activeOpacity={0.85}
            className="items-center justify-center rounded-full"
            style={{
              width: playButtonSize,
              height: playButtonSize,
              backgroundColor: colors.isLight ? colors.text : "#EDEDEA",
              opacity: track ? 1 : 0.55,
            }}
            accessibilityLabel={isPlaying ? "Pause" : "Play"}
          >
            <MaterialCommunityIcons
              name={isPlaying ? "pause" : "play"}
              size={isCompact ? 26 : 30}
              color={colors.bg}
              style={isPlaying ? undefined : { marginLeft: 2 }}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onSkipNext}
            disabled={!track || !onSkipNext}
            activeOpacity={0.78}
            className="items-center justify-center"
            style={{
              width: sideBtnSize,
              height: sideBtnSize,
              borderRadius: sideBtnSize / 2,
              backgroundColor: colors.isLight
                ? "rgba(20,20,22,0.08)"
                : "rgba(255,255,255,0.08)",
              opacity: track ? 1 : 0.4,
            }}
            accessibilityLabel="Next track"
          >
            <MaterialCommunityIcons
              name="skip-next"
              size={isCompact ? 20 : 22}
              color={colors.text}
            />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
