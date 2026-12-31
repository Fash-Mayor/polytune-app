import React from "react";
import {
  Modal,
  Pressable,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../hooks/useTheme";
import type { StudyMode } from "../../types/learning";

type StudyModePickerModalProps = {
  visible: boolean;
  activeMode: StudyMode;
  isPro: boolean;
  hasTranslationEnabled: boolean;
  onSelectMode: (mode: StudyMode) => void;
  onClose: () => void;
};

type ModeOption = {
  mode: StudyMode;
  title: string;
  description: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  isProOnly: boolean;
};

const MODE_OPTIONS: readonly ModeOption[] = [
  {
    mode: "learn",
    title: "Learn (Default)",
    description: "Show lyrics, romanisation & translation per your Settings layout.",
    icon: "eye-outline",
    isProOnly: false,
  },
  {
    mode: "blur",
    title: "Blur Translation",
    description: "Hide translations until tapped to test your comprehension.",
    icon: "eye-off-outline",
    isProOnly: false,
  },
  {
    mode: "cloze",
    title: "Smart Cloze (Listen & Catch)",
    description: "Masks 1–2 key words in each lyric line — tap any line to reveal.",
    icon: "puzzle-outline",
    isProOnly: true,
  },
  {
    mode: "immersion",
    title: "Immersion Mode",
    description: "Native script only — tap any line to peek without changing Settings.",
    icon: "glasses",
    isProOnly: true,
  },
];

export function StudyModePickerModal({
  visible,
  activeMode,
  isPro,
  hasTranslationEnabled,
  onSelectMode,
  onClose,
}: StudyModePickerModalProps) {
  const { accentColor, colors } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="justify-end flex-1 bg-black/75"
        style={{
          paddingHorizontal: 12,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card">
          <View className="flex-row items-center justify-between px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center">
              <View
                className="items-center justify-center w-9 h-9 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="school-outline"
                  size={19}
                  color={accentColor}
                />
              </View>
              <View>
                <Text className="text-base font-outfit-bold text-mine-white">
                  Study Mode
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  Progressive training wheels while you listen
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Study Mode picker"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <View className="p-4 gap-2.5">
            {MODE_OPTIONS.map((opt) => {
              const selected = activeMode === opt.mode;
              const disabledBlur =
                opt.mode === "blur" && !hasTranslationEnabled;

              return (
                <TouchableOpacity
                  key={opt.mode}
                  disabled={disabledBlur}
                  onPress={() => onSelectMode(opt.mode)}
                  activeOpacity={0.8}
                  className="flex-row items-center p-3.5 border rounded-2xl"
                  style={{
                    borderColor: selected ? accentColor : colors.border,
                    backgroundColor: selected
                      ? `${accentColor}1C`
                      : colors.surface,
                    opacity: disabledBlur ? 0.45 : 1,
                  }}
                >
                  <View
                    className="items-center justify-center w-10 h-10 mr-3 rounded-xl"
                    style={{
                      backgroundColor: selected
                        ? `${accentColor}28`
                        : colors.card,
                    }}
                  >
                    <MaterialCommunityIcons
                      name={opt.icon}
                      size={20}
                      color={selected ? accentColor : colors.text}
                    />
                  </View>

                  <View className="flex-1 pr-2">
                    <View className="flex-row items-center gap-1.5">
                      <Text className="text-sm font-outfit-bold text-mine-white">
                        {opt.title}
                      </Text>
                      {opt.isProOnly && !isPro ? (
                        <View
                          className="flex-row items-center px-1.5 py-0.5 rounded-md"
                          style={{ backgroundColor: `${accentColor}26` }}
                        >
                          <MaterialCommunityIcons
                            name="crown"
                            size={10}
                            color={accentColor}
                          />
                          <Text
                            className="ml-0.5 text-[10px] font-outfit-bold"
                            style={{ color: accentColor }}
                          >
                            ENCORE
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                      {disabledBlur
                        ? "Enable Translation in Settings → Lyrics Layout to use Blur mode."
                        : opt.description}
                    </Text>
                  </View>

                  {selected ? (
                    <MaterialCommunityIcons
                      name="check-circle"
                      size={20}
                      color={accentColor}
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
}
