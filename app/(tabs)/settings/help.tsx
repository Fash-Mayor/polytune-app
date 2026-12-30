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
    title: "Getting Started, Auto-Detect & Search",
    summary: "Auto-detect any Android music player or search any song manually.",
    bullets: [
      "Auto-Detect: Grant Android Notification Access so PolyTune reads your active music controls locally — it never reads chats, emails, or records your audio.",
      "Play a song in Spotify, YouTube Music, Apple Music, or any player, then tap View Lyrics on the Now Playing tab.",
      "Manual Search: Switch to Search at the top of Now Playing (or use it anytime even without Notification Access) to pick from live song suggestions or enter any title and artist manually.",
      "If a playing track isn't showing up, tap Not detecting your music? to check playback, Battery settings, or Notification Access.",
    ],
  },
  {
    id: "live_lyrics",
    icon: "microphone-variant",
    title: "Live Lyrics, Karaoke, Study Modes & Sync",
    summary: "Customize lyric layers, explanation language, Karaoke stage, loops, and timing.",
    bullets: [
      "Use Settings -> Karaoke & Lyrics Layout to reorder or toggle Original, Romanised, and Translation lines, or turn on blurred album-art Karaoke Mode.",
      "Change the language for translations, Deep Dives, Song Lessons, and Quizzes anytime in Settings -> Explain Songs In.",
      "Use the floating bottom bar on lyrics to switch Study Modes (Learn, Blur, Smart Cloze, Immersion), set a Chorus A/B Loop, save tracks Offline (Encore), or open Sync Fix to nudge timing (-5.0s to +5.0s) and report drift.",
    ],
  },
  {
    id: "share_cards",
    icon: "card-text-outline",
    title: "Share Lyrics & Learning Recap Cards",
    summary: "Turn favorite verses or study progress into themed shareable cards.",
    bullets: [
      "Tap Share in the floating lyrics bar, pick any 1 to 4 lines (even non-consecutive), and choose a card style matching your active theme.",
      "Open Recap on the Learn tab to export This Month or All-Time learning summary cards.",
      "Share Cards carry the PolyTune logo, song details, and your chosen lyric layers ready for social sharing.",
    ],
  },
  {
    id: "deep_dive_lessons",
    icon: "school-outline",
    title: "AI Deep Dive & Song Lessons",
    summary: "Word-by-word breakdowns, grammar notes, and post-song quizzes.",
    bullets: [
      "Tap ✦ or long-press any lyric line for AI Deep Dive: natural + literal meaning, IPA/phonetics, grammar notes, word tokens, and everyday examples.",
      "Tap Lesson & Quiz right from the Now Playing dashboard bar (or the top bar inside lyrics) for a full Song Briefing (8–12 Key Words, 2 Grammar Patterns) and a 5-question quiz drawn from a 10-question bank.",
      "Encore members can tap New Lesson & Quiz for fresh vocabulary, angles, and questions.",
    ],
  },
  {
    id: "levels_flashcards",
    icon: "stairs-up",
    title: "Learning Level (0/30), Flashcards & Reminders",
    summary: "Tailor breakdown depth, review FSRS flashcards, and set custom reminders.",
    bullets: [
      "Choose your starting Learning Level in Settings -> Learning Level. Every Deep Dive, Song Lesson, and Quiz adapts its explanation depth to your setting.",
      "Pass 30 unique song quizzes (≥80%) at your current depth as a milestone to unlock deeper grammar & nuance breakdowns — or adjust depth freely anytime.",
      "Save words as Flashcards on the Learn tab (FSRS spaced repetition), or mark easy words as Known so they never take up deck slots.",
      "Set a daily Study Reminder for any exact time using the scrollable time picker (or quick presets) in Settings -> Notifications & Reminders — where you can also pause Auto-Detect or manage Android Notification Access.",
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
      "When a track has no lyrics found, open Feedback -> Upload Lyrics to paste Original, Romanised, or English lyrics (up to 1 song/day).",
      "Original uploads auto-fill Romanised + Translation; Romanised uploads reconstruct native script + translate; English-only uploads display directly.",
      "Existing tracks can't be overwritten, and after 7 days PolyTune automatically checks providers for a synced upgrade.",
    ],
  },
  {
    id: "encore_quotas",
    icon: "crown-outline",
    title: "PolyTune Encore & 3-Day Trial",
    summary: "What's included on Free, the 3-day trial, and PolyTune Encore.",
    bullets: [
      "Synced Lyrics: Free for every listener (cached tracks stay unlimited; 3 new uncached track translations/day on Free).",
      "Daily Taste on Free: 4 AI Deep Dives/day, 1 new Song Lesson/day (revisits stay free forever), 20 saved flashcards, and 4 preset themes.",
      "PolyTune Encore (plus automatic 3-Day Trial for new accounts, 1x per device & account): Unlimited translations, lessons, fresh lesson regeneration, breakdowns & flashcards, AI Pronunciation Coach, Chorus A/B Loop, Smart Cloze & Immersion modes, Offline downloads, and Custom Color Studio / Disco.",
      "PolyTune sends friendly heads-up reminders before your 3-day trial ends, and everything you saved or studied stays safe even if you move to Free.",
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
                      <Text className="flex-1 ml-2.5 text-xs leading-5 font-sans text-mine-white">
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
