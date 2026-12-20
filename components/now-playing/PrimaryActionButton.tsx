import { Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../../hooks/useTheme";

type PrimaryActionButtonProps = {
  hasTrack: boolean;
  onPress: () => void;
  compact?: boolean;
};

export function PrimaryActionButton({
  hasTrack,
  onPress,
  compact = false,
}: PrimaryActionButtonProps) {
  const { accentColor } = useTheme();

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      className="flex-row items-center justify-center mx-4 rounded-pill shadow-glow"
      style={{
        paddingVertical: compact ? 13 : 15,
        backgroundColor: accentColor,
      }}
      accessibilityLabel={hasTrack ? "View lyrics" : "Check what's playing"}
    >
      <MaterialCommunityIcons
        name={hasTrack ? "text-box-search-outline" : "music-circle-outline"}
        size={compact ? 18 : 20}
        color="#121212"
        style={{ marginRight: 8 }}
      />
      <Text
        className="font-outfit-bold text-[#121212]"
        style={{ fontSize: compact ? 15 : 16 }}
      >
        {hasTrack ? "View Lyrics" : "Check What's Playing"}
      </Text>
    </TouchableOpacity>
  );
}
