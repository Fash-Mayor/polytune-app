import { useEffect, useState } from "react";
import { Modal, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../hooks/useTheme";
import { formatTrialRemaining } from "../utils/entitlement";

export const QUICK_TOUR_SEEN_KEY = "@polytune:quick_tour_seen_v1";

type TourSlide = {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
};

const TOUR_SLIDES: TourSlide[] = [
  {
    icon: "music-note-outline",
    eyebrow: "Step 1 of 3 • Listen Together",
    title: "Live Synced Lyrics & Sync Fix",
    description:
      "Play any song in Spotify, YouTube Music, or your favorite player, then tap Start Translation on the Now Playing tab.",
    highlights: [
      "Show Original, Romanised, and Translation lines together",
      "Switch Target Translation Language anytime in Settings",
      "Tap Sync Fix if lyrics arrive slightly early or late",
    ],
  },
  {
    icon: "auto-fix",
    eyebrow: "Step 2 of 3 • Study & Share",
    title: "Deep Dive, Lessons & Share Cards",
    description:
      "Every song becomes an interactive study session — explore grammar right inside the lyrics or share your favorite lines.",
    highlights: [
      "Double-tap any lyric line for AI Deep Dive & word breakdowns",
      "Open Song Lesson for Key Words, Grammar Patterns & 5-question Quizzes",
      "Tap the Share icon to select any 1–4 lines as a themed Lyrics Card",
    ],
  },
  {
    icon: "crown-outline",
    eyebrow: "Step 3 of 3 • Master Languages",
    title: "Flashcards, Levels & Speaking",
    description:
      "Build long-term memory with smart flashcards, level up your mastery, and practice speaking out loud with AI feedback.",
    highlights: [
      "Set your Learning Level in Settings & pass 100 quizzes (≥80%) to level up",
      "Review due words with FSRS spaced repetition on the Learn tab",
      "Check your pronunciation with AI Pronunciation Coach",
    ],
  },
];

type QuickTourModalProps = {
  visible: boolean;
  onClose: () => void;
  isTrialActive?: boolean;
  trialEndsAt?: string | null;
};

export function QuickTourModal({
  visible,
  onClose,
  isTrialActive = false,
  trialEndsAt = null,
}: QuickTourModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (visible) {
      setStep(0);
    }
  }, [visible]);

  const slide = TOUR_SLIDES[step] ?? TOUR_SLIDES[0]!;
  const isLast = step === TOUR_SLIDES.length - 1;
  const trialCountdown = isTrialActive
    ? formatTrialRemaining(trialEndsAt)
    : null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View
        className="justify-center flex-1 px-5 bg-black/80"
        style={{
          paddingTop: Math.max(insets.top + 12, 24),
          paddingBottom: Math.max(insets.bottom + 12, 24),
        }}
      >
        <View className="w-full max-w-md p-5 mx-auto border rounded-3xl border-mine-border bg-mine-card">
          {/* Top Bar */}
          <View className="flex-row items-center justify-between">
            <Text
              className="text-xs tracking-wider uppercase font-outfit-bold"
              style={{ color: accentColor }}
            >
              {slide.eyebrow}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Skip quick tour"
            >
              <Text className="text-xs font-outfit-semibold text-mine-muted">
                Skip
              </Text>
            </TouchableOpacity>
          </View>

          {/* Icon + Title */}
          <View className="items-center mt-5">
            <View
              className="items-center justify-center w-16 h-16 border rounded-full"
              style={{
                borderColor: `${accentColor}55`,
                backgroundColor: `${accentColor}1E`,
              }}
            >
              <MaterialCommunityIcons
                name={slide.icon}
                size={32}
                color={accentColor}
              />
            </View>

            <Text className="mt-4 text-xl text-center font-outfit-bold text-mine-white">
              {slide.title}
            </Text>
            <Text className="mt-2 text-xs leading-5 text-center font-sans text-mine-muted">
              {slide.description}
            </Text>
          </View>

          {/* Highlights */}
          <View className="p-4 mt-5 border rounded-2xl border-mine-border bg-mine-bg gap-3">
            {slide.highlights.map((bullet) => (
              <View key={bullet} className="flex-row items-start">
                <MaterialCommunityIcons
                  name="check-circle"
                  size={16}
                  color={accentColor}
                  style={{ marginTop: 1 }}
                />
                <Text className="flex-1 ml-2.5 text-xs leading-4 font-outfit-medium text-mine-white">
                  {bullet}
                </Text>
              </View>
            ))}
          </View>

          {/* Active 3-Day Trial Callout on Final Slide */}
          {isLast && isTrialActive ? (
            <View className="flex-row items-center px-3.5 py-2.5 mt-4 border rounded-xl border-emerald-500/40 bg-emerald-500/15">
              <MaterialCommunityIcons name="crown" size={16} color="#34D399" />
              <Text className="flex-1 ml-2 text-xs font-outfit-semibold text-emerald-300">
                Your 3-day PolyTune Encore trial is active
                {trialCountdown ? ` (${trialCountdown})` : ""}!
              </Text>
            </View>
          ) : null}

          {/* Pagination Dots */}
          <View className="flex-row items-center justify-center gap-2 mt-5">
            {TOUR_SLIDES.map((s, idx) => (
              <View
                key={s.title}
                className="h-2 rounded-full"
                style={{
                  width: idx === step ? 20 : 8,
                  backgroundColor: idx === step ? accentColor : "#3F3F46",
                }}
              />
            ))}
          </View>

          {/* Navigation Controls */}
          <View className="flex-row gap-3 mt-5">
            {step > 0 ? (
              <TouchableOpacity
                onPress={() => setStep((s) => Math.max(0, s - 1))}
                className="flex-1 py-3 border rounded-pill border-mine-border"
              >
                <Text className="text-sm text-center font-outfit-semibold text-mine-white">
                  Back
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => {
                if (isLast) {
                  onClose();
                } else {
                  setStep((s) => Math.min(TOUR_SLIDES.length - 1, s + 1));
                }
              }}
              className="flex-1 py-3 rounded-pill"
              style={{ backgroundColor: accentColor }}
            >
              <Text className="text-sm text-center font-outfit-bold text-mine-bg">
                {isLast ? "Get Started" : "Next"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
