import { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SettingsSubHeader } from "../../../components/settings/SettingsSubHeader";
import { QuickTourModal } from "../../../components/QuickTourModal";
import { useTheme } from "../../../hooks/useTheme";
import { usePurchases } from "../../../hooks/usePurchases";

type HelpSection = {
  id: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  summary: string;
  bullets: string[];
};

const HELP_SECTIONS: HelpSection[] = [
  {
    id: "getting_started",
    icon: "headphones",
    title: "Getting Started & Music Apps",
    summary: "Connect Spotify, YouTube Music, or any Android player in seconds.",
    bullets: [
      "PolyTune reads your active media session locally via Android Notification Access — it never intercepts passwords or notifications from chats.",
      "Start playing a song in Spotify, YouTube Music, Apple Music, or any media app, then open PolyTune.",
      "Tap Start Translation on the Now Playing screen when you want lyrics fetched for the current song.",
    ],
  },
  {
    id: "live_lyrics",
    icon: "microphone-variant",
    title: "Live Lyrics, Karaoke & Sync Fix",
    summary: "Customize lyric lines, study modes, and timing offsets.",
    bullets: [
      "Use Settings -> Karaoke & Lyrics Layout to reorder or toggle Original, Romanised, and Translation lines, or turn on album-art Karaoke glow.",
      "Use the Study Mode pill on Now Playing to switch between Learn, Blur Translation, Smart Cloze (hides words you're learning), and Immersion (Encore).",
      "If synced lyrics drift ahead or behind the beat, tap Sync Fix to nudge timing or report an out-of-sync track.",
    ],
  },
  {
    id: "share_cards",
    icon: "card-text-outline",
    title: "Share Lyrics Cards (1–4 Lines)",
    summary: "Turn any favorite verse into an image carrying your active theme.",
    bullets: [
      "Tap the Share button in the floating bottom bar on Now Playing.",
      "Tap any 1 to 4 lines in the lyrics — they don't even have to be consecutive.",
      "Your Share Card automatically includes the PolyTune logo, song title, artist, active accent color, and your enabled lyric layers.",
    ],
  },
  {
    id: "deep_dive_lessons",
    icon: "school-outline",
    title: "AI Deep Dive & Song Lessons",
    summary: "Word-by-word breakdowns, grammar notes, and post-song quizzes.",
    bullets: [
      "Double-tap or long-press any lyric line for AI Deep Dive: natural + literal meaning, IPA/phonetics, grammar notes, word tokens, and everyday examples.",
      "Tap Lesson / Quiz in Now Playing for a full Song Briefing (5–8 Key Words, 2 Grammar Patterns) and a 5-question quiz drawn from a 10-question bank.",
      "Encore members can tap New Lesson & Quiz up to 5 times/day (2/day on 3-day trial) to get fresh vocabulary, angles, and questions.",
    ],
  },
  {
    id: "levels_flashcards",
    icon: "stairs-up",
    title: "Learning Levels (0/100) & Flashcards",
    summary: "Tailor AI difficulty to Beginner, Intermediate, or Advanced.",
    bullets: [
      "Choose your starting Learning Level once in Settings -> Learning Level. Every Deep Dive, Song Lesson, and Quiz adapts to your tier.",
      "Score 80%+ on unique song quizzes to fill your 0/100 Level Mastery bar and unlock the next tier — or switch freely anytime.",
      "Save words as Flashcards on the Learn tab (FSRS spaced repetition), or mark easy words as Known so they never take up deck slots.",
    ],
  },
  {
    id: "pronunciation",
    icon: "microphone",
    title: "AI Pronunciation Coach",
    summary: "Speak lyrics out loud and get instant word-level feedback.",
    bullets: [
      "Tap Speak inside Lyric Deep Dive or Flashcard Review to open Pronunciation Coach (included with 3-day Trial & PolyTune Encore).",
      "Listen to normal or slow reference audio first, then hold/tap Record for up to 12 seconds.",
      "AI scores clarity (0–100), shows Good / Close / Missed tags per word, and gives targeted pronunciation tips.",
    ],
  },
  {
    id: "upload_lyrics",
    icon: "cloud-upload-outline",
    title: "Uploading Missing Lyrics",
    summary: "Contribute lyrics when a track isn't found in providers yet.",
    bullets: [
      "When a track has no lyrics found, open the Upload tab to paste Original, Romanised, or English lyrics (up to 1 song/day).",
      "Original uploads auto-fill Romanised + Translation; Romanised uploads reconstruct native script + translate; English-only uploads display directly.",
      "Existing tracks can't be overwritten, and after 7 days PolyTune automatically checks providers for a synced upgrade.",
    ],
  },
  {
    id: "encore_quotas",
    icon: "crown-outline",
    title: "PolyTune Encore, 3-Day Trial & Limits",
    summary: "Exact daily and weekly allowances across Free, Trial, and Encore.",
    bullets: [
      "Free Plan: Unlimited cached lyrics, 3 new uncached tracks/day, 2 AI Deep Dives/day, 2 new Song Lessons/week (revisits stay free forever), 20 saved vocab cards, and 4 preset themes.",
      "3-Day Reverse Trial (New Accounts, 1x per device & account): Unlocks all Encore perks automatically with 5 Pronunciation checks/day & 2 fresh lesson regenerations/day.",
      "Paid PolyTune Encore: Unlimited new tracks, Deep Dives, Song Lessons & Vocab cards, 30 Pronunciation checks/day, 5 fresh lesson regenerations/day, Offline Downloads, Chorus A/B Loop, Cloze/Immersion modes, Custom Color Studio & Disco Mode.",
    ],
  },
];

export default function HelpSettingsScreen() {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();
  const { isTrialActive, trialEndsAt } = usePurchases();
  const [expandedId, setExpandedId] = useState<string | null>("getting_started");
  const [showTour, setShowTour] = useState(false);

  return (
    <ScrollView
      className="flex-1 bg-mine-bg"
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingBottom: insets.bottom + 28,
        paddingHorizontal: 20,
      }}
      showsVerticalScrollIndicator={false}
    >
      <SettingsSubHeader
        title="Help & How-To"
        description="Everything you can do in PolyTune and how each feature works."
      />

      {/* Quick Tour Replay Card */}
      <View
        className="flex-row items-center justify-between p-4 mb-5 border rounded-card"
        style={{
          borderColor: `${accentColor}55`,
          backgroundColor: `${accentColor}14`,
        }}
      >
        <View className="flex-row items-center flex-1 pr-3">
          <View
            className="items-center justify-center w-10 h-10 rounded-full"
            style={{ backgroundColor: `${accentColor}28` }}
          >
            <MaterialCommunityIcons
              name="compass-outline"
              size={22}
              color={accentColor}
            />
          </View>
          <View className="flex-1 ml-3">
            <Text className="text-sm font-outfit-bold text-mine-white">
              3-Step Quick Tour
            </Text>
            <Text className="mt-0.5 text-xs font-sans text-mine-muted">
              A 30-second visual walkthrough of PolyTune.
            </Text>
          </View>
        </View>

        <TouchableOpacity
          onPress={() => setShowTour(true)}
          activeOpacity={0.85}
          className="px-4 py-2 rounded-pill"
          style={{ backgroundColor: accentColor }}
        >
          <Text className="text-xs font-outfit-bold text-mine-bg">
            Replay Tour
          </Text>
        </TouchableOpacity>
      </View>

      {/* Expandable Accordions */}
      <View className="gap-3">
        {HELP_SECTIONS.map((section) => {
          const isOpen = expandedId === section.id;
          return (
            <View
              key={section.id}
              className="overflow-hidden border rounded-card border-mine-border bg-mine-card"
            >
              <TouchableOpacity
                onPress={() =>
                  setExpandedId((prev) =>
                    prev === section.id ? null : section.id,
                  )
                }
                activeOpacity={0.8}
                className="flex-row items-center p-4"
              >
                <View
                  className="items-center justify-center w-10 h-10 rounded-full"
                  style={{ backgroundColor: `${accentColor}20` }}
                >
                  <MaterialCommunityIcons
                    name={section.icon}
                    size={20}
                    color={accentColor}
                  />
                </View>

                <View className="flex-1 px-3">
                  <Text className="text-sm font-outfit-semibold text-mine-white">
                    {section.title}
                  </Text>
                  <Text
                    className="mt-0.5 text-xs font-sans text-mine-muted"
                    numberOfLines={isOpen ? 3 : 1}
                  >
                    {section.summary}
                  </Text>
                </View>

                <MaterialCommunityIcons
                  name={isOpen ? "chevron-up" : "chevron-down"}
                  size={20}
                  color="#A1A1AA"
                />
              </TouchableOpacity>

              {isOpen ? (
                <View className="px-4 pt-2 pb-4 border-t border-mine-border gap-2.5 bg-mine-bg/40">
                  {section.bullets.map((bullet) => (
                    <View key={bullet} className="flex-row items-start">
                      <View
                        className="w-1.5 h-1.5 mt-1.5 rounded-full"
                        style={{ backgroundColor: accentColor }}
                      />
                      <Text className="flex-1 ml-2.5 text-xs leading-5 font-sans text-zinc-200">
                        {bullet}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      <QuickTourModal
        visible={showTour}
        onClose={() => setShowTour(false)}
        isTrialActive={isTrialActive}
        trialEndsAt={trialEndsAt}
      />
    </ScrollView>
  );
}
