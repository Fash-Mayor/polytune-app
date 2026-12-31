import { memo } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
import { useTheme } from "../../hooks/useTheme";
import { isValidAlbumArtUri } from "../../utils/albumArt";

type KaraokeBackdropProps = {
  albumArt?: string | null;
  dominantColor: string;
  accentColor: string;
  active: boolean;
};

export const KaraokeBackdrop = memo(function KaraokeBackdrop({
  albumArt,
  dominantColor,
  accentColor,
  active,
}: KaraokeBackdropProps) {
  const { colors, surface } = useTheme();
  const hasArt = isValidAlbumArtUri(albumArt);

  if (!active) {
    return null;
  }

  const baseBackground = colors.isLight
    ? colors.bg
    : hasArt
      ? dominantColor
      : colors.bg;

  const legibilityScrim = colors.isLight
    ? "rgba(245, 242, 235, 0.78)"
    : surface === "tinted"
      ? `${colors.bg}B8`
      : "rgba(10, 10, 14, 0.50)";

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { overflow: "hidden", backgroundColor: baseBackground },
      ]}
    >
      {hasArt && albumArt ? (
        <Image
          source={{ uri: albumArt }}
          blurRadius={Platform.OS === "ios" ? 10 : 4}
          resizeMode="cover"
          style={[StyleSheet.absoluteFill, { transform: [{ scale: 1.06 }] }]}
        />
      ) : null}

      {/* Surface-aware scrim ensures crisp lyric legibility over bright or dark album art */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: legibilityScrim },
        ]}
      />

      {/* Subtle theme-harmonized stage tint */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: `${accentColor}14` },
        ]}
      />
    </View>
  );
});
