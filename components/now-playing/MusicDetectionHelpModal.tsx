import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";

type MusicDetectionHelpModalProps = {
  visible: boolean;
  onClose: () => void;
  onOpenBatterySettings: () => void;
  onOpenNotificationAccess: () => void;
};

/**
 * Play-safe 3-step troubleshooting sheet for music detection and OEM
 * background killers (Xiaomi/MIUI/HyperOS, Tecno, Infinix, Samsung).
 */
export function MusicDetectionHelpModal({
  visible,
  onClose,
  onOpenBatterySettings,
  onOpenNotificationAccess,
}: MusicDetectionHelpModalProps) {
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

        <View
          className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card"
          style={{ maxHeight: "88%" }}
        >
          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-5 pb-4 border-b border-mine-border">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-10 h-10 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="music-note-off-outline"
                  size={20}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Not detecting your music?
                </Text>
                <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                  Make sure a song is playing, or fix Android background battery
                  limits.
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close music detection help"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 14 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Step 1 */}
            <View className="p-4 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-start">
                <View
                  className="items-center justify-center w-6 h-6 mt-0.5 mr-3 rounded-full"
                  style={{ backgroundColor: accentColor }}
                >
                  <Text
                    className="text-xs font-outfit-bold"
                    style={{ color: colors.onAccent }}
                  >
                    1
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-outfit-bold text-mine-white">
                    Are you playing a song?
                  </Text>
                  <Text className="mt-1 text-xs leading-5 font-sans text-mine-muted">
                    Play a song in Spotify, YouTube Music, Apple Music, or any
                    music player first. PolyTune detects your track
                    automatically while music is playing — then return here or
                    tap Check What&apos;s Playing.
                  </Text>
                </View>
              </View>
            </View>

            {/* Step 2 */}
            <View className="p-4 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-start">
                <View className="items-center justify-center w-6 h-6 mt-0.5 mr-3 rounded-full bg-mine-input border border-mine-border">
                  <Text className="text-xs font-outfit-bold text-mine-white">
                    2
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-outfit-bold text-mine-white">
                    Set Battery to Unrestricted
                  </Text>
                  <Text className="mt-1 text-xs leading-5 font-sans text-mine-muted">
                    Open PolyTune&apos;s App Info → tap Battery → choose
                    Unrestricted (or No restrictions on Xiaomi/MIUI).
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={onOpenBatterySettings}
                activeOpacity={0.85}
                className="flex-row items-center justify-center py-3 mt-4 rounded-pill"
                style={{ backgroundColor: accentColor }}
              >
                <MaterialCommunityIcons
                  name="cog-outline"
                  size={17}
                  color={colors.onAccent}
                />
                <Text
                  className="ml-2 text-xs font-outfit-bold"
                  style={{ color: colors.onAccent }}
                >
                  Open App Battery Settings
                </Text>
              </TouchableOpacity>
            </View>

            {/* Step 3 */}
            <View className="p-4 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-start">
                <View className="items-center justify-center w-6 h-6 mt-0.5 mr-3 rounded-full bg-mine-input border border-mine-border">
                  <Text className="text-xs font-outfit-bold text-mine-white">
                    3
                  </Text>
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-outfit-bold text-mine-white">
                    Toggle Notification Access (if still stuck)
                  </Text>
                  <Text className="mt-1 text-xs leading-5 font-sans text-mine-muted">
                    If the OS froze the listener, open Notification Access,
                    switch PolyTune Off for 2 seconds, then switch it back On.
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={onOpenNotificationAccess}
                activeOpacity={0.8}
                className="flex-row items-center justify-center py-3 mt-4 border rounded-pill border-mine-border bg-mine-input"
              >
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={16}
                  color={colors.text}
                />
                <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                  Open Notification Access
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>

          <View className="px-5 pt-3 pb-4 border-t border-mine-border bg-mine-card">
            <TouchableOpacity
              onPress={onClose}
              activeOpacity={0.8}
              className="py-3 border rounded-pill border-mine-border"
            >
              <Text className="text-xs text-center font-outfit-semibold text-mine-white">
                Done
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
