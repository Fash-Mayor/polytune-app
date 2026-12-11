import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../hooks/useTheme";
import { formatTrialRemaining } from "../utils/entitlement";

export type EncoreFeatureKey =
  | "general"
  | "pronunciation"
  | "song_lesson"
  | "lesson_regen"
  | "deep_dive"
  | "vocab"
  | "offline"
  | "study_mode"
  | "themes"
  | "recap_palette"
  | "lyrics_quota";

type FeatureSpotlight = {
  title: string;
  subtitle: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
};

const FEATURE_SPOTLIGHTS: Record<EncoreFeatureKey, FeatureSpotlight> = {
  general: {
    title: "PolyTune Encore",
    subtitle: "Unlock unlimited AI learning tools, speaking practice, and full customization.",
    icon: "crown",
  },
  pronunciation: {
    title: "AI Pronunciation Coach",
    subtitle: "Get instant word-by-word speaking feedback — 30 checks/day with Encore.",
    icon: "microphone",
  },
  song_lesson: {
    title: "Unlimited Song Lessons & Quizzes",
    subtitle: "Study every new track without weekly caps and level up to 100 passed quizzes.",
    icon: "school",
  },
  lesson_regen: {
    title: "Fresh Lesson & Quiz Generator",
    subtitle: "Generate up to 5 brand-new lessons and quizzes per day so you never repeat drills.",
    icon: "creation",
  },
  deep_dive: {
    title: "Unlimited AI Deep Dives",
    subtitle: "Break down grammar, nuances, IPA, and word meanings on every lyric line.",
    icon: "auto-fix",
  },
  vocab: {
    title: "Unlimited Vocabulary Bank",
    subtitle: "Free holds up to 20 saved cards. Go Encore to grow an unlimited SRS deck.",
    icon: "cards",
  },
  offline: {
    title: "Offline Lyrics & Chorus A/B Loop",
    subtitle: "Pin songs permanently for offline travel listening and loop tricky sections.",
    icon: "cloud-download",
  },
  study_mode: {
    title: "Cloze & Immersion Modes",
    subtitle: "Hide saved vocabulary in lyrics or read pure native script as a pro challenge.",
    icon: "eye-off-outline",
  },
  themes: {
    title: "Custom Color Picker & Disco Mode",
    subtitle: "Dial in any vibrant accent color or let Disco Mode pulse through the spectrum.",
    icon: "palette",
  },
  recap_palette: {
    title: "Encore Recap Card Palettes",
    subtitle: "Unlock Midnight Gold, Sunset Neon, and Emerald Studio themes for your Recap.",
    icon: "card-text-outline",
  },
  lyrics_quota: {
    title: "Unlimited New Track Translations",
    subtitle: "Translate any new song anytime — no daily limit on uncached tracks.",
    icon: "translate",
  },
};

type ComparisonRow = {
  feature: string;
  freeValue: string;
  encoreValue: string;
  highlightKeys?: EncoreFeatureKey[];
};

const COMPARISON_ROWS: ComparisonRow[] = [
  {
    feature: "Cached Lyrics Streaming",
    freeValue: "Unlimited",
    encoreValue: "Unlimited",
  },
  {
    feature: "New Song Translations",
    freeValue: "3 / day",
    encoreValue: "Unlimited",
    highlightKeys: ["lyrics_quota"],
  },
  {
    feature: "AI Lyric Deep Dives",
    freeValue: "2 / day",
    encoreValue: "Unlimited",
    highlightKeys: ["deep_dive"],
  },
  {
    feature: "Song Lessons & Quizzes",
    freeValue: "2 / week",
    encoreValue: "Unlimited + 5 fresh/day",
    highlightKeys: ["song_lesson", "lesson_regen"],
  },
  {
    feature: "AI Pronunciation Coach",
    freeValue: "Locked",
    encoreValue: "30 checks / day",
    highlightKeys: ["pronunciation"],
  },
  {
    feature: "Saved Flashcards Deck",
    freeValue: "20 cards",
    encoreValue: "Unlimited",
    highlightKeys: ["vocab"],
  },
  {
    feature: "Offline Lyrics & A/B Loop",
    freeValue: "Locked",
    encoreValue: "Unlocked",
    highlightKeys: ["offline"],
  },
  {
    feature: "Cloze & Immersion Modes",
    freeValue: "Locked",
    encoreValue: "Unlocked",
    highlightKeys: ["study_mode"],
  },
  {
    feature: "Custom Colors & Disco Mode",
    freeValue: "4 presets",
    encoreValue: "Full picker + Disco",
    highlightKeys: ["themes", "recap_palette"],
  },
];

type EncoreComparisonModalProps = {
  visible: boolean;
  feature?: EncoreFeatureKey;
  isTrialActive?: boolean;
  trialEndsAt?: string | null;
  busy?: boolean;
  onContinue: () => void;
  onCancel: () => void;
};

export function EncoreComparisonModal({
  visible,
  feature = "general",
  isTrialActive = false,
  trialEndsAt = null,
  busy = false,
  onContinue,
  onCancel,
}: EncoreComparisonModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();
  const spotlight = FEATURE_SPOTLIGHTS[feature] ?? FEATURE_SPOTLIGHTS.general;
  const trialRemaining = isTrialActive
    ? formatTrialRemaining(trialEndsAt)
    : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
    >
      <View
        className="justify-center flex-1 px-4 bg-black/80"
        style={{
          paddingTop: Math.max(insets.top + 12, 24),
          paddingBottom: Math.max(insets.bottom + 12, 24),
        }}
      >
        <View className="w-full max-w-md mx-auto overflow-hidden border rounded-3xl border-mine-border bg-mine-card max-h-[90%]">
          {/* Header */}
          <View className="px-5 pt-5 pb-4 border-b border-mine-border">
            <View className="flex-row items-center justify-between">
              <View
                className="flex-row items-center px-2.5 py-1 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="crown"
                  size={14}
                  color={accentColor}
                />
                <Text
                  className="ml-1.5 text-[11px] tracking-wider uppercase font-outfit-bold"
                  style={{ color: accentColor }}
                >
                  PolyTune Encore
                </Text>
              </View>

              {trialRemaining ? (
                <View className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/40">
                  <Text className="text-[11px] font-outfit-semibold text-emerald-400">
                    Trial • {trialRemaining}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={onCancel}
                  disabled={busy}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  className="items-center justify-center w-8 h-8 rounded-full bg-mine-input"
                  accessibilityLabel="Close Encore comparison"
                >
                  <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
                </TouchableOpacity>
              )}
            </View>

            <Text className="mt-3 text-xl font-outfit-bold text-mine-white">
              Don't stop when the track ends.
            </Text>

            <View
              className="flex-row items-start p-3 mt-3 border rounded-2xl"
              style={{
                borderColor: `${accentColor}44`,
                backgroundColor: `${accentColor}14`,
              }}
            >
              <View
                className="items-center justify-center w-8 h-8 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}28` }}
              >
                <MaterialCommunityIcons
                  name={spotlight.icon}
                  size={17}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-outfit-bold text-mine-white">
                  {spotlight.title}
                </Text>
                <Text className="mt-0.5 text-xs leading-4 font-sans text-mine-muted">
                  {spotlight.subtitle}
                </Text>
              </View>
            </View>
          </View>

          {/* Free vs. Encore Comparison Table */}
          <ScrollView
            className="px-5"
            contentContainerStyle={{ paddingVertical: 14 }}
            showsVerticalScrollIndicator={false}
          >
            <View className="flex-row items-center px-3 pb-2 mb-1">
              <Text className="flex-1 text-[11px] tracking-wider uppercase font-outfit-bold text-mine-muted">
                Feature
              </Text>
              <Text className="w-20 text-center text-[11px] tracking-wider uppercase font-outfit-bold text-mine-muted">
                Free
              </Text>
              <Text
                className="w-28 text-right text-[11px] tracking-wider uppercase font-outfit-bold"
                style={{ color: accentColor }}
              >
                Encore
              </Text>
            </View>

            <View className="overflow-hidden border rounded-2xl border-mine-border bg-mine-bg">
              {COMPARISON_ROWS.map((row, idx) => {
                const isSpotlighted = Boolean(
                  row.highlightKeys?.includes(feature),
                );
                return (
                  <View
                    key={row.feature}
                    className={`flex-row items-center px-3 py-2.5 ${
                      idx > 0 ? "border-t border-mine-border" : ""
                    }`}
                    style={
                      isSpotlighted
                        ? { backgroundColor: `${accentColor}16` }
                        : undefined
                    }
                  >
                    <Text
                      className="flex-1 pr-2 text-xs font-outfit-semibold text-mine-white"
                      numberOfLines={2}
                    >
                      {row.feature}
                    </Text>
                    <Text
                      className="w-20 text-center text-[11px] font-sans text-mine-muted"
                      numberOfLines={2}
                    >
                      {row.freeValue}
                    </Text>
                    <Text
                      className="w-28 text-right text-[11px] font-outfit-bold"
                      style={{ color: accentColor }}
                      numberOfLines={2}
                    >
                      {row.encoreValue}
                    </Text>
                  </View>
                );
              })}
            </View>
          </ScrollView>

          {/* Actions */}
          <View className="px-5 pt-3 pb-5 border-t border-mine-border bg-mine-card">
            <TouchableOpacity
              onPress={onContinue}
              disabled={busy}
              activeOpacity={0.85}
              className="flex-row items-center justify-center py-3.5 rounded-pill"
              style={{
                backgroundColor: accentColor,
                opacity: busy ? 0.7 : 1,
              }}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#121212" />
              ) : (
                <>
                  <MaterialCommunityIcons
                    name="crown"
                    size={17}
                    color="#121212"
                  />
                  <Text className="ml-2 text-sm font-outfit-bold text-mine-bg">
                    Continue to Plans
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onCancel}
              disabled={busy}
              activeOpacity={0.75}
              className="py-3 mt-2 rounded-pill"
            >
              <Text className="text-xs text-center font-outfit-semibold text-mine-muted">
                Not Now
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
