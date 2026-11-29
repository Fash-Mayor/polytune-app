import {
  ActivityIndicator,
  Image,
  Pressable,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  DEFAULT_TARGET_LANGUAGE,
  getTargetLanguageMeta,
  type TargetLanguageCode,
} from "../../constants/languages";
import { isValidAlbumArtUri, PLACEHOLDER_ART } from "../../utils/albumArt";
import type { CurrentTrack } from "../../types/media";
import { useTheme } from "../../hooks/useTheme";

type SqueezedTrackHeaderProps = {
  track: CurrentTrack | null;
  onPress: () => void;
  onResync: () => void;
  resyncing?: boolean;
  targetLanguage?: TargetLanguageCode;
  onPressLanguage?: () => void;
};

export function SqueezedTrackHeader({
  track,
  onPress,
  onResync,
  resyncing = false,
  targetLanguage = DEFAULT_TARGET_LANGUAGE,
  onPressLanguage,
}: SqueezedTrackHeaderProps) {
  const hasArt = isValidAlbumArtUri(track?.albumArt);
  const { accentColor } = useTheme();
  const langMeta = getTargetLanguageMeta(targetLanguage);

  return (
    <Pressable
      onPress={onPress}
      className="flex-row items-center px-4 py-3 border-b bg-mine-bg"
      style={{ borderBottomColor: accentColor }}
    >
      <Image
        key={
          track
            ? `${track.title ?? "unknown"}::${track.artist ?? "unknown"}::${track.albumArt ?? "none"}`
            : "placeholder-art"
        }
        source={hasArt && track ? { uri: track.albumArt } : PLACEHOLDER_ART}
        style={{
          width: 44,
          height: 44,
          borderRadius: 8,
          marginRight: 12,
          backgroundColor: "#252525",
        }}
        resizeMode="cover"
      />

      <View className="flex-1 min-w-0">
        <Text className="text-sm font-outfit-semibold text-mine-white" numberOfLines={1}>
          {track?.title ?? "Unknown track"}
        </Text>
        <Text className="font-sans text-xs text-mine-muted" numberOfLines={1}>
          {track?.artist ?? "Unknown artist"}
        </Text>
      </View>

      {onPressLanguage ? (
        <TouchableOpacity
          onPress={onPressLanguage}
          hitSlop={8}
          className="flex-row items-center justify-center h-10 px-2.5 ml-2 border rounded-full border-mine-border bg-mine-card"
          style={
            targetLanguage !== DEFAULT_TARGET_LANGUAGE
              ? { borderColor: `${accentColor}88` }
              : undefined
          }
          accessibilityLabel={`Change translation language (${langMeta.name})`}
        >
          <MaterialCommunityIcons
            name="translate"
            size={15}
            color={accentColor}
          />
          <Text className="ml-1 text-xs font-outfit-bold text-mine-white">
            {langMeta.shortLabel}
          </Text>
        </TouchableOpacity>
      ) : null}

      <TouchableOpacity
        onPress={onResync}
        disabled={resyncing}
        hitSlop={12}
        className="items-center justify-center w-10 h-10 ml-2 border rounded-full border-mine-border bg-mine-card"
        accessibilityLabel="Re-sync lyrics"
      >
        {resyncing ? (
          <ActivityIndicator size="small" color={accentColor} />
        ) : (
          <MaterialCommunityIcons name="sync" size={20} color={accentColor} />
        )}
      </TouchableOpacity>
    </Pressable>
  );
}
