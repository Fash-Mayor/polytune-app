import React, { useEffect, useState } from "react";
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
import { useTheme } from "../hooks/useTheme";
import {
  getTargetLanguageMeta,
  SUPPORTED_TARGET_LANGUAGES,
  type TargetLanguageCode,
} from "../constants/languages";

type LanguagePickerModalProps = {
  visible: boolean;
  selectedLanguage: TargetLanguageCode;
  mode?: "settings" | "onboarding";
  onSelect: (language: TargetLanguageCode) => void;
  onClose: () => void;
};

export function LanguagePickerModal({
  visible,
  selectedLanguage,
  mode = "settings",
  onSelect,
  onClose,
}: LanguagePickerModalProps) {
  const { accentColor, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const isOnboarding = mode === "onboarding";
  const [draftLanguage, setDraftLanguage] =
    useState<TargetLanguageCode>(selectedLanguage);

  useEffect(() => {
    if (visible) {
      setDraftLanguage(selectedLanguage);
    }
  }, [visible, selectedLanguage]);

  const activeLanguage = isOnboarding ? draftLanguage : selectedLanguage;
  const draftMeta = getTargetLanguageMeta(draftLanguage);

  const handleDismiss = () => {
    if (isOnboarding) {
      onSelect(draftLanguage);
    }
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={handleDismiss}
    >
      <View
        className="justify-end flex-1 bg-black/80"
        style={{
          paddingHorizontal: 16,
          paddingTop: insets.top + 24,
          paddingBottom: Math.max(insets.bottom + 16, 28),
        }}
      >
        <Pressable className="flex-1" onPress={handleDismiss} />

        <View className="w-full p-6 border rounded-3xl border-mine-border bg-mine-card">
          <View className="items-center mb-4">
            <View
              className="items-center justify-center mb-3 rounded-full w-14 h-14"
              style={{ backgroundColor: `${accentColor}22` }}
            >
              <MaterialCommunityIcons
                name="translate"
                size={28}
                color={accentColor}
              />
            </View>
            <Text className="text-xl text-center font-outfit-bold text-mine-white">
              {isOnboarding ? "Choose Your Study Language" : "Study Language"}
            </Text>
            <Text className="mt-1 text-sm text-center font-sans text-mine-muted">
              {isOnboarding
                ? "Sets the language for lyric translations, Deep Dives, song briefings, quizzes, and speaking feedback. You can change this anytime in Settings."
                : "Choose the language for lyric translations, Deep Dives, song briefings, quizzes, and speaking feedback."}
            </Text>
          </View>

          <ScrollView
            style={{ maxHeight: 360 }}
            showsVerticalScrollIndicator={false}
          >
            <View className="gap-2.5 pb-1">
              {SUPPORTED_TARGET_LANGUAGES.map((lang) => {
                const isSelected = lang.code === activeLanguage;
                return (
                  <TouchableOpacity
                    key={lang.code}
                    onPress={() => {
                      if (isOnboarding) {
                        setDraftLanguage(lang.code);
                        return;
                      }
                      onSelect(lang.code);
                      onClose();
                    }}
                    activeOpacity={0.75}
                    className="flex-row items-center px-3.5 py-3 border rounded-2xl bg-mine-input"
                    style={{
                      borderColor: isSelected ? accentColor : "#2A2A2A",
                      backgroundColor: isSelected
                        ? `${accentColor}16`
                        : colors.surface,
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${lang.name} (${lang.nativeName})`}
                  >
                    <View
                      className="items-center justify-center w-10 h-8 mr-3 rounded-lg"
                      style={{
                        backgroundColor: isSelected
                          ? `${accentColor}2A`
                          : "#2A2A2A",
                      }}
                    >
                      <Text
                        className="text-xs font-outfit-bold"
                        style={{
                          color: isSelected ? accentColor : "#D4D4D8",
                        }}
                      >
                        {lang.shortLabel}
                      </Text>
                    </View>

                    <View className="flex-1 min-w-0 pr-2">
                      <Text
                        className="text-base font-outfit-semibold text-mine-white"
                        numberOfLines={1}
                      >
                        {lang.name}
                      </Text>
                      {lang.nativeName !== lang.name ? (
                        <Text
                          className="text-xs font-sans text-mine-muted"
                          numberOfLines={1}
                        >
                          {lang.nativeName}
                        </Text>
                      ) : null}
                    </View>

                    {isSelected ? (
                      <MaterialCommunityIcons
                        name="check-circle"
                        size={22}
                        color={accentColor}
                      />
                    ) : (
                      <View className="w-5 h-5 border rounded-full border-mine-border" />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          {isOnboarding ? (
            <TouchableOpacity
              onPress={() => {
                onSelect(draftLanguage);
                onClose();
              }}
              activeOpacity={0.85}
              className="items-center justify-center w-full py-3.5 mt-4 rounded-pill"
              style={{ backgroundColor: accentColor }}
            >
              <Text
                numberOfLines={1}
                className="text-sm font-outfit-bold text-mine-bg"
              >
                Continue in {draftMeta.name}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center w-full py-3 mt-4 border rounded-pill border-mine-border"
            >
              <Text className="text-sm font-outfit-semibold text-mine-white">
                Cancel
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
}
