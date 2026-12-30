import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";

type NotificationAccessDisclosureModalProps = {
  visible: boolean;
  onClose: () => void;
  onContinue: () => void;
};

/**
 * Prominent disclosure shown before opening Android Notification Access
 * settings from manual search mode, matching the onboarding disclosure copy.
 */
export function NotificationAccessDisclosureModal({
  visible,
  onClose,
  onContinue,
}: NotificationAccessDisclosureModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor, colors } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="justify-end flex-1 bg-black/80"
        style={{
          paddingHorizontal: 12,
          paddingTop: insets.top + 20,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card">
          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-5 pb-4 border-b border-mine-border">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-10 h-10 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="headphones"
                  size={20}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Enable Auto-Detect
                </Text>
                <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                  Sync lyrics automatically with whatever song you&apos;re
                  playing
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close auto-detect disclosure"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          {/* Body */}
          <View className="p-5">
            <View className="p-4 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-start">
                <View
                  className="items-center justify-center w-8 h-8 mr-3 rounded-lg"
                  style={{ backgroundColor: `${accentColor}1E` }}
                >
                  <MaterialCommunityIcons
                    name="shield-check-outline"
                    size={18}
                    color={accentColor}
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-outfit-bold text-mine-white">
                    Reads music controls only
                  </Text>
                  <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                    Detects the song you&apos;re playing to sync lyrics — never
                    reads chats, emails, or records your audio.
                  </Text>
                </View>
              </View>

              <View className="flex-row items-start pt-3 mt-3 border-t border-mine-border">
                <View className="items-center justify-center w-8 h-8 mr-3 rounded-lg bg-amber-500/15">
                  <MaterialCommunityIcons
                    name="information-outline"
                    size={18}
                    color="#F59E0B"
                  />
                </View>
                <View className="flex-1">
                  <Text className="text-xs font-outfit-bold text-amber-300">
                    Android warning heads-up
                  </Text>
                  <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                    Android shows a generic &ldquo;read all notifications&rdquo;
                    prompt for any media listener. PolyTune ignores everything
                    except music controls.
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* Footer */}
          <View className="px-5 pt-3 pb-4 border-t border-mine-border bg-mine-card">
            <TouchableOpacity
              onPress={onContinue}
              activeOpacity={0.85}
              className="flex-row items-center justify-center py-3.5 rounded-pill"
              style={{ backgroundColor: accentColor }}
              accessibilityRole="button"
              accessibilityLabel="Continue to Notification Access Settings"
            >
              <MaterialCommunityIcons
                name="headphones"
                size={18}
                color={colors.onAccent}
              />
              <Text
                className="ml-2 text-xs font-outfit-bold"
                style={{ color: colors.onAccent }}
              >
                Continue to Settings
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.8}
              className="py-3 mt-2.5 border rounded-pill border-mine-border"
            >
              <Text className="text-xs text-center font-outfit-semibold text-mine-white">
                Not now
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
