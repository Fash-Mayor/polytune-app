import { useState, type ReactNode } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Constants from "expo-constants";
import { LanguagePickerModal } from "../../../components/LanguagePickerModal";
import { LearningLevelModal } from "../../../components/settings/LearningLevelModal";
import { StudyReminderModal } from "../../../components/settings/StudyReminderModal";
import { getTargetLanguageMeta } from "../../../constants/languages";
import {
  LEARNER_LEVEL_META,
  LEVEL_UP_QUIZ_PASS_TARGET,
} from "../../../utils/learnerLevel";
import { formatReminderTime } from "../../../utils/studyReminder";
import { useTheme } from "../../../hooks/useTheme";
import { usePreferences } from "../../../hooks/usePreferences";
import { useLearning } from "../../../hooks/useLearning";
import type { LineKind } from "../../../providers/PreferencesProvider";
import { useAuth } from "../../../hooks/useAuth";
import { usePurchases } from "../../../hooks/usePurchases";
import {
  DISCO_THEME_COLORS,
  THEME_PRESETS,
  THEME_SURFACES,
} from "../../../constants/themePresets";

const LINE_KIND_LABELS: Record<LineKind, string> = {
  o: "Original",
  r: "Romanised",
  tr: "Translation",
};

type SettingsLinkCardProps = {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  subtitle: string;
  accentColor: string;
  trailingAccessory?: ReactNode;
  onPress: () => void;
};

function SettingsLinkCard({
  icon,
  title,
  subtitle,
  accentColor,
  trailingAccessory,
  onPress,
}: SettingsLinkCardProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      className="flex-row items-center p-4 mb-3 border rounded-card border-mine-border bg-mine-card"
    >
      <View
        className="items-center justify-center w-12 h-12 rounded-full"
        style={{ backgroundColor: `${accentColor}22` }}
      >
        <MaterialCommunityIcons name={icon} size={24} color={accentColor} />
      </View>

      <View className="flex-1 px-3.5">
        <Text className="text-base font-outfit-semibold text-mine-white">
          {title}
        </Text>
        <Text
          className="mt-1 font-sans text-xs leading-4 text-mine-muted"
          numberOfLines={2}
        >
          {subtitle}
        </Text>
      </View>

      <View className="flex-row items-center gap-2">
        {trailingAccessory}
        <MaterialCommunityIcons
          name="chevron-right"
          size={22}
          color="#71717A"
        />
      </View>
    </TouchableOpacity>
  );
}

function SectionHeader({ label }: { label: string }) {
  return (
    <Text className="mt-3 mb-2.5 text-xs tracking-wider uppercase font-outfit-semibold text-mine-muted">
      {label}
    </Text>
  );
}

export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { accentColor, surface, themeMode, isDiscoMode, isCustomTheme } =
    useTheme();
  const {
    karaokeMode,
    lineLayout,
    targetLanguage,
    setTargetLanguage,
    studyReminder,
  } = usePreferences();
  const [showLanguagePicker, setShowLanguagePicker] = useState(false);
  const [showLevelModal, setShowLevelModal] = useState(false);
  const [showReminderModal, setShowReminderModal] = useState(false);
  const { user } = useAuth();
  const { isPaidPro, isTrialActive } = usePurchases();
  const { learnerLevel, levelQuizPasses } = useLearning();
  const levelMeta = LEARNER_LEVEL_META[learnerLevel];
  const cappedPasses = Math.min(levelQuizPasses, LEVEL_UP_QUIZ_PASS_TARGET);
  const levelReadyToAdvance =
    levelMeta.nextLevel !== null &&
    levelQuizPasses >= LEVEL_UP_QUIZ_PASS_TARGET;
  const targetLangMeta = getTargetLanguageMeta(targetLanguage);
  const activeLanguageLabel =
    targetLangMeta.nativeName !== targetLangMeta.name
      ? `${targetLangMeta.name} (${targetLangMeta.nativeName})`
      : targetLangMeta.name;

  const activeThemeLabel = isDiscoMode
    ? "Disco Mode"
    : isCustomTheme
      ? `Custom (${accentColor.toUpperCase()})`
      : (THEME_PRESETS.find((preset) => preset.id === themeMode)?.name ??
        "Classic Green");

  const activeSurfaceLabel =
    THEME_SURFACES.find((entry) => entry.id === surface)?.name ??
    "Obsidian Dark";

  const activeLayoutSummary = lineLayout
    .map((kind) => LINE_KIND_LABELS[kind])
    .join(" + ");

  const accountSummary = user
    ? (user.user_metadata?.full_name ??
      user.user_metadata?.name ??
      user.email ??
      "Signed in")
    : "Not signed in";

  const planSummary = isPaidPro
    ? "PolyTune Encore"
    : isTrialActive
      ? "Encore Trial"
      : "Free plan";

  const navigateTo = (href: Href) => {
    router.push(href);
  };

  return (
    <ScrollView
      className="flex-1 bg-mine-bg"
      contentContainerStyle={{
        paddingTop: insets.top + 16,
        paddingBottom: insets.bottom + 24,
        paddingHorizontal: 20,
      }}
      showsVerticalScrollIndicator={false}
    >
      <View className="mb-4">
        <Text className="text-[28px] font-outfit-bold text-mine-white">
          Settings
        </Text>
        <Text className="mt-1 font-sans text-sm text-mine-muted">
          Your PolyTune preferences, all in one place.
        </Text>
      </View>

      <SectionHeader label="Display & Lyrics" />

      <SettingsLinkCard
        icon="microphone-variant"
        title="Karaoke & Lyrics Layout"
        subtitle={`Karaoke ${karaokeMode ? "On" : "Off"} • ${activeLayoutSummary}`}
        accentColor={accentColor}
        onPress={() => navigateTo("/settings/karaoke")}
      />

      <SettingsLinkCard
        icon="translate"
        title="Study Language"
        subtitle={`${activeLanguageLabel} • Translations, lessons, quizzes & AI notes`}
        accentColor={accentColor}
        trailingAccessory={
          <View
            className="px-2 py-0.5 rounded-md"
            style={{ backgroundColor: `${accentColor}22` }}
          >
            <Text
              className="text-xs font-outfit-bold"
              style={{ color: accentColor }}
            >
              {targetLangMeta.shortLabel}
            </Text>
          </View>
        }
        onPress={() => setShowLanguagePicker(true)}
      />

      <SectionHeader label="Personalization" />

      <SettingsLinkCard
        icon="palette-outline"
        title="Theme"
        subtitle={`${activeThemeLabel} • ${activeSurfaceLabel}`}
        accentColor={accentColor}
        trailingAccessory={
          isDiscoMode ? (
            <View className="flex-row gap-1">
              {DISCO_THEME_COLORS.slice(0, 3).map((color) => (
                <View
                  key={color}
                  className="w-3 h-3 border rounded-full border-white/30"
                  style={{ backgroundColor: color }}
                />
              ))}
            </View>
          ) : (
            <View
              className="w-3.5 h-3.5 border rounded-full border-white/30"
              style={{ backgroundColor: accentColor }}
            />
          )
        }
        onPress={() => navigateTo("/settings/appearance")}
      />

      <SettingsLinkCard
        icon="stairs-up"
        title="Learning Level"
        subtitle={
          levelMeta.nextLevel
            ? `${levelMeta.label} breakdowns (${levelMeta.cefrRange}) • ${cappedPasses}/${LEVEL_UP_QUIZ_PASS_TARGET} lessons passed`
            : `${levelMeta.label} breakdowns (${levelMeta.cefrRange}) • Deepest mode (${levelQuizPasses} passed)`
        }
        accentColor={accentColor}
        trailingAccessory={
          levelReadyToAdvance ? (
            <View
              className="px-2 py-0.5 rounded-md"
              style={{ backgroundColor: "#10B98126" }}
            >
              <Text className="text-[11px] font-outfit-bold text-emerald-400">
                READY
              </Text>
            </View>
          ) : (
            <View
              className="px-2 py-0.5 rounded-md"
              style={{ backgroundColor: `${accentColor}22` }}
            >
              <Text
                className="text-[11px] font-outfit-bold"
                style={{ color: accentColor }}
              >
                {levelMeta.label.toUpperCase()}
              </Text>
            </View>
          )
        }
        onPress={() => setShowLevelModal(true)}
      />

      <SettingsLinkCard
        icon="bell-ring-outline"
        title="Study Reminders"
        subtitle={
          studyReminder.enabled
            ? `Daily at ${formatReminderTime(studyReminder.hour, studyReminder.minute)} • Only when due or streak at risk`
            : "Off • Gentle nudges when lyric flashcards are due"
        }
        accentColor={accentColor}
        trailingAccessory={
          studyReminder.enabled ? (
            <View
              className="px-2 py-0.5 rounded-md"
              style={{ backgroundColor: `${accentColor}22` }}
            >
              <Text
                className="text-[11px] font-outfit-bold"
                style={{ color: accentColor }}
              >
                ON
              </Text>
            </View>
          ) : null
        }
        onPress={() => setShowReminderModal(true)}
      />

      <SectionHeader label="Account & About" />

      <SettingsLinkCard
        icon="help-circle-outline"
        title="Help & How-To"
        subtitle="Feature guide, shortcuts, plan limits & Quick Tour"
        accentColor={accentColor}
        onPress={() => navigateTo("/settings/help")}
      />

      <SettingsLinkCard
        icon="account-circle-outline"
        title="Account & Subscription"
        subtitle={`${accountSummary} • ${planSummary} & Legal`}
        accentColor={accentColor}
        onPress={() => navigateTo("/settings/account")}
      />

      <Text className="mt-4 mb-2 text-xs text-center font-sans text-mine-dim">
        PolyTune {Constants.expoConfig?.version ?? ""}
      </Text>

      <LanguagePickerModal
        visible={showLanguagePicker}
        selectedLanguage={targetLanguage}
        onSelect={setTargetLanguage}
        onClose={() => setShowLanguagePicker(false)}
      />

      <StudyReminderModal
        visible={showReminderModal}
        onClose={() => setShowReminderModal(false)}
      />

      <LearningLevelModal
        visible={showLevelModal}
        onClose={() => setShowLevelModal(false)}
      />
    </ScrollView>
  );
}
