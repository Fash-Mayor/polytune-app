import { ActivityIndicator, Text, TouchableOpacity } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useTheme } from "../hooks/useTheme";

type PolyTuneGoogleButtonProps = {
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  label?: string;
};

/**
 * PolyTune-themed Google Sign-In pill button matching the primary CTA styling.
 */
export function PolyTuneGoogleButton({
  onPress,
  disabled = false,
  loading = false,
  label = "Continue with Google",
}: PolyTuneGoogleButtonProps) {
  const { accentColor } = useTheme();
  const isDisabled = disabled || loading;

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={loading ? "Signing in with Google" : label}
      className="flex-row items-center justify-center py-4 px-4 rounded-pill shadow-glow"
      style={{
        backgroundColor: accentColor,
        opacity: isDisabled ? 0.7 : 1,
      }}
    >
      {loading ? (
        <>
          <ActivityIndicator size="small" color="#121212" />
          <Text
            numberOfLines={1}
            textBreakStrategy="simple"
            ellipsizeMode="clip"
            maxFontSizeMultiplier={1.2}
            className="ml-2.5 text-base font-outfit-bold text-mine-bg"
            style={{
              fontFamily: "Outfit_700Bold",
              includeFontPadding: false,
              flexShrink: 1,
            }}
          >
            Signing in...
          </Text>
        </>
      ) : (
        <>
          <MaterialCommunityIcons name="google" size={20} color="#121212" />
          <Text
            numberOfLines={1}
            textBreakStrategy="simple"
            ellipsizeMode="clip"
            maxFontSizeMultiplier={1.2}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            className="ml-2.5 text-base font-outfit-bold text-mine-bg"
            style={{
              fontFamily: "Outfit_700Bold",
              includeFontPadding: false,
              flexShrink: 1,
            }}
          >
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}
