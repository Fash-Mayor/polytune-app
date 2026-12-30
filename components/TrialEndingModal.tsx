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
import type { ActiveTrialAlert } from "../utils/trialAlerts";

type TrialEndingModalProps = {
  visible: boolean;
  alert: ActiveTrialAlert | null;
  remainingLabel: string | null;
  vocabCount: number;
  songsStudiedCount: number;
  busy?: boolean;
  onUpgrade: () => void;
  onDismiss: () => void;
};

const ENCORE_PERKS = [
  "Unlimited lyric translations & AI Deep Dives",
  "Unlimited Song Lessons & Quizzes",
  "AI Pronunciation Coach speaking feedback",
  "Offline Downloads, Cloze/Immersion & Chorus Loop",
] as const;

export function TrialEndingModal({
  visible,
  alert,
  remainingLabel,
  vocabCount,
  songsStudiedCount,
  busy = false,
  onUpgrade,
  onDismiss,
}: TrialEndingModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();

  if (!alert) return null;

  const isUrgent = alert.urgency === "urgent";
  const badgeColor = isUrgent ? "#FBBF24" : accentColor;

  const savedSummary =
    vocabCount > 0 || songsStudiedCount > 0
      ? `Everything you built stays safe (${[
          vocabCount > 0
            ? `${vocabCount} saved ${vocabCount === 1 ? "flashcard" : "flashcards"}`
            : "",
          songsStudiedCount > 0
            ? `${songsStudiedCount} studied ${songsStudiedCount === 1 ? "song" : "songs"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · ")}).`
      : "Your flashcards deck, streaks, and studied Song Lessons stay safely stored.";

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (!busy) onDismiss();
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
          <View className="px-5 pt-5 pb-4 border-b border-mine-border">
            <View className="flex-row items-center justify-between">
              <View
                className={`flex-row items-center px-2.5 py-1 rounded-full ${
                  isUrgent ? "border border-amber-500/40 bg-amber-500/15" : ""
                }`}
                style={
                  !isUrgent
                    ? { backgroundColor: `${accentColor}22` }
                    : undefined
                }
              >
                <MaterialCommunityIcons
                  name="timer-sand"
                  size={14}
                  color={badgeColor}
                />
                <Text
                  className={`ml-1.5 text-[11px] tracking-wider uppercase font-outfit-bold ${
                    isUrgent ? "text-amber-300" : ""
                  }`}
                  style={!isUrgent ? { color: accentColor } : undefined}
                >
                  Encore Trial Reminder
                </Text>
              </View>

              <TouchableOpacity
                onPress={onDismiss}
                disabled={busy}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                className="items-center justify-center w-8 h-8 rounded-full bg-mine-input"
                accessibilityLabel="Dismiss trial reminder"
              >
                <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
              </TouchableOpacity>
            </View>

            <Text className="mt-3 text-xl font-outfit-bold text-mine-white">
              {alert.modalHeadline}
            </Text>

            {remainingLabel ? (
              <Text
                className="mt-1 text-xs font-outfit-semibold"
                style={{ color: badgeColor }}
              >
                {remainingLabel}
              </Text>
            ) : null}

            <Text className="mt-2 text-xs leading-5 font-sans text-mine-muted">
              {alert.modalBody}
            </Text>
          </View>

          <ScrollView
            className="px-5"
            contentContainerStyle={{ paddingVertical: 14 }}
            showsVerticalScrollIndicator={false}
          >
            <View className="p-3.5 border rounded-2xl border-emerald-500/35 bg-emerald-500/10">
              <View className="flex-row items-center mb-1.5">
                <MaterialCommunityIcons
                  name="shield-check-outline"
                  size={16}
                  color="#34D399"
                />
                <Text className="ml-1.5 text-xs tracking-wider uppercase font-outfit-bold text-emerald-300">
                  Your Progress Is Safe
                </Text>
              </View>
              <Text className="text-xs leading-4 font-sans text-mine-white">
                {savedSummary}
              </Text>
            </View>

            <View className="p-3.5 mt-3 border rounded-2xl border-mine-border bg-mine-bg">
              <Text className="mb-2 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                Keep Unlocked With Encore
              </Text>
              <View className="gap-2">
                {ENCORE_PERKS.map((perk) => (
                  <View key={perk} className="flex-row items-start">
                    <MaterialCommunityIcons
                      name="check-circle"
                      size={14}
                      color={accentColor}
                      style={{ marginTop: 1 }}
                    />
                    <Text className="flex-1 ml-2 text-xs leading-4 font-sans text-mine-white">
                      {perk}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>

          <View className="px-5 pt-3 pb-5 border-t border-mine-border bg-mine-card">
            <TouchableOpacity
              onPress={onUpgrade}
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
                  <Text
                    numberOfLines={1}
                    className="ml-2 text-sm font-outfit-bold text-mine-bg"
                  >
                    Keep PolyTune Encore
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onDismiss}
              disabled={busy}
              activeOpacity={0.75}
              className="py-3 mt-2 border rounded-pill border-mine-border"
            >
              <Text
                numberOfLines={1}
                className="text-xs text-center font-outfit-semibold text-mine-white"
              >
                Not now
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
