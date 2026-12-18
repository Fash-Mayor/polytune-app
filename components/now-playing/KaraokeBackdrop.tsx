import { memo } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";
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
  const hasArt = isValidAlbumArtUri(albumArt);

  if (!active) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { overflow: "hidden", backgroundColor: dominantColor },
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

      {/* Base dark scrim ensures crisp lyric legibility over bright album art */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "rgba(10, 10, 14, 0.48)" },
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

      {/* Top and bottom depth scrims behind header and floating actions */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: 96,
          backgroundColor: "rgba(10, 10, 14, 0.36)",
        }}
      />
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          bottom: 0,
          left: 0,
          right: 0,
          height: 96,
          backgroundColor: "rgba(10, 10, 14, 0.36)",
        }}
      />
    </View>
  );
});
