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
import {
  ENCORE_FREE_DEEP_DIVE_PER_DAY,
  ENCORE_FREE_NEW_LYRICS_PER_DAY,
  ENCORE_FREE_SONG_LESSONS_PER_WEEK,
  ENCORE_FREE_VOCAB_LIMIT,
  formatEndedDate,
  type DowngradeEvent,
} from "../utils/entitlement";
import { LEVEL_UP_QUIZ_PASS_TARGET } from "../utils/learnerLevel";

type EncoreDowngradeModalProps = {
  visible: boolean;
  event: DowngradeEvent | null;
  vocabCount: number;
  songsStudiedCount: number;
  levelQuizPasses: number;
  didRevertPremiumTheme: boolean;
  busy?: boolean;
  restoring?: boolean;
  onUpgrade: () => void;
  onContinueFree: () => void;
  onRestore?: () => void;
};

export function EncoreDowngradeModal({
  visible,
  event,
  vocabCount,
  songsStudiedCount,
  levelQuizPasses,
  didRevertPremiumTheme,
  busy = false,
  restoring = false,
  onUpgrade,
  onContinueFree,
  onRestore,
}: EncoreDowngradeModalProps) {
  const insets = useSafeAreaInsets();
  const { accentColor } = useTheme();

  if (!event) return null;

  const isTrialEnded = event.reason === "trial_ended";
  const hasBillingIssue =
    event.reason === "subscription_expired" && event.hasBillingIssue;
  const endedLabel = formatEndedDate(event.endedAt);
  const cappedPasses = Math.min(levelQuizPasses, LEVEL_UP_QUIZ_PASS_TARGET);
  const isActionBusy = busy || restoring;

  const badgeText = isTrialEnded
    ? "3-Day Trial Ended"
    : hasBillingIssue
      ? "Billing Issue"
      : "Encore Paused";

  const headline = isTrialEnded
    ? "Your PolyTune Encore trial has wrapped up"
    : "Your PolyTune Encore membership ended";

  const subheadline = isTrialEnded
    ? "Your account has moved to the Free plan. Everything you studied and saved is safe — and you can unlock Encore anytime."
    : hasBillingIssue
      ? "There was a payment issue on Google Play so your Encore access paused. Update your payment method or renew below to pick up right where you left off."
      : "Your Encore subscription didn't renew, so your account is now on the Free plan. Everything you built stays safe here.";

  const vocabSafeText =
    vocabCount > ENCORE_FREE_VOCAB_LIMIT
      ? `All ${vocabCount} saved flashcards stay yours to review & delete (Free unlocks adding new cards under ${ENCORE_FREE_VOCAB_LIMIT} or anytime with Encore).`
      : vocabCount > 0
        ? `All ${vocabCount} saved ${vocabCount === 1 ? "flashcard stays" : "flashcards stay"} intact and ready for review.`
        : "Your flashcards deck and study streaks stay safely stored.";

  const songsSafeText =
    songsStudiedCount > 0
      ? `All ${songsStudiedCount} studied Song ${songsStudiedCount === 1 ? "Lesson remains" : "Lessons remain"} unlocked to revisit free forever.`
      : "Any Song Lessons you study stay unlocked to revisit free forever.";

  const freeChanges: string[] = [
    ...(didRevertPremiumTheme
      ? ["Your Custom / Disco accent theme switched back to Classic Green."]
      : []),
    `New uncached tracks: ${ENCORE_FREE_NEW_LYRICS_PER_DAY}/day (cached songs always stream unlimited).`,
    `AI Lyric Deep Dives: ${ENCORE_FREE_DEEP_DIVE_PER_DAY} unique lines/day.`,
    `Song Lessons & Quizzes: ${ENCORE_FREE_SONG_LESSONS_PER_WEEK} new songs/week.`,
    `Saved Vocab Deck cap: ${ENCORE_FREE_VOCAB_LIMIT} new card slots.`,
    "Paused perks: AI Pronunciation Coach, Fresh Lesson Generator, Offline Downloads, Cloze & Immersion modes, Chorus A/B Loop, and Custom Color Studio / Disco.",
  ];

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      statusBarTranslucent
      onRequestClose={() => {
        if (!isActionBusy) onContinueFree();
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
                className={`flex-row items-center px-2.5 py-1 rounded-full ${
                  hasBillingIssue ? "border border-amber-500/40 bg-amber-500/15" : ""
                }`}
                style={
                  !hasBillingIssue
                    ? { backgroundColor: `${accentColor}22` }
                    : undefined
                }
              >
                <MaterialCommunityIcons
                  name={
                    isTrialEnded
                      ? "timer-sand-empty"
                      : hasBillingIssue
                        ? "alert-circle-outline"
                        : "crown-outline"
                  }
                  size={14}
                  color={hasBillingIssue ? "#FBBF24" : accentColor}
                />
                <Text
                  className={`ml-1.5 text-[11px] tracking-wider uppercase font-outfit-bold ${
                    hasBillingIssue ? "text-amber-300" : ""
                  }`}
                  style={!hasBillingIssue ? { color: accentColor } : undefined}
                >
                  {badgeText}
                </Text>
              </View>

              <TouchableOpacity
                onPress={onContinueFree}
                disabled={isActionBusy}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                className="items-center justify-center w-8 h-8 rounded-full bg-mine-input"
                accessibilityLabel="Continue with Free plan"
              >
                <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
              </TouchableOpacity>
            </View>

            <Text className="mt-3 text-xl font-outfit-bold text-mine-white">
              {headline}
            </Text>

            {endedLabel ? (
              <Text className="mt-1 text-[11px] font-outfit-semibold text-mine-dim">
                Ended {endedLabel}
              </Text>
            ) : null}

            <Text className="mt-2 text-xs leading-5 font-sans text-mine-muted">
              {subheadline}
            </Text>
          </View>

          {/* Body */}
          <ScrollView
            className="px-5"
            contentContainerStyle={{ paddingVertical: 14 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Card 1: Reassurance */}
            <View className="p-3.5 border rounded-2xl border-emerald-500/35 bg-emerald-500/10">
              <View className="flex-row items-center mb-2">
                <MaterialCommunityIcons
                  name="shield-check-outline"
                  size={16}
                  color="#34D399"
                />
                <Text className="ml-1.5 text-xs tracking-wider uppercase font-outfit-bold text-emerald-300">
                  Everything You Earned Is Safe
                </Text>
              </View>

              <View className="gap-2">
                <View className="flex-row items-start">
                  <MaterialCommunityIcons
                    name="check-circle"
                    size={14}
                    color="#34D399"
                    style={{ marginTop: 2 }}
                  />
                  <Text className="flex-1 ml-2 text-xs leading-4 font-sans text-zinc-200">
                    {vocabSafeText}
                  </Text>
                </View>

                <View className="flex-row items-start">
                  <MaterialCommunityIcons
                    name="check-circle"
                    size={14}
                    color="#34D399"
                    style={{ marginTop: 2 }}
                  />
                  <Text className="flex-1 ml-2 text-xs leading-4 font-sans text-zinc-200">
                    {songsSafeText}
                  </Text>
                </View>

                <View className="flex-row items-start">
                  <MaterialCommunityIcons
                    name="check-circle"
                    size={14}
                    color="#34D399"
                    style={{ marginTop: 2 }}
                  />
                  <Text className="flex-1 ml-2 text-xs leading-4 font-sans text-zinc-200">
                    Your Learning Level progress ({cappedPasses}/{LEVEL_UP_QUIZ_PASS_TARGET} quizzes passed) and unlimited cached lyrics remain intact.
                  </Text>
                </View>
              </View>
            </View>

            {/* Card 2: Free Plan Changes */}
            <View className="p-3.5 mt-3 border rounded-2xl border-mine-border bg-mine-bg">
              <Text className="mb-2 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                What Switches to Free
              </Text>

              <View className="gap-2">
                {freeChanges.map((item) => (
                  <View key={item} className="flex-row items-start">
                    <View
                      className="w-1.5 h-1.5 mt-1.5 rounded-full"
                      style={{ backgroundColor: accentColor }}
                    />
                    <Text className="flex-1 ml-2 text-xs leading-4 font-sans text-mine-muted">
                      {item}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </ScrollView>

          {/* Actions */}
          <View className="px-5 pt-3 pb-5 border-t border-mine-border bg-mine-card">
            <TouchableOpacity
              onPress={onUpgrade}
              disabled={isActionBusy}
              activeOpacity={0.85}
              className="flex-row items-center justify-center py-3.5 rounded-pill"
              style={{
                backgroundColor: accentColor,
                opacity: isActionBusy ? 0.7 : 1,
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
                    {isTrialEnded
                      ? "Unlock PolyTune Encore"
                      : "Renew PolyTune Encore"}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onContinueFree}
              disabled={isActionBusy}
              activeOpacity={0.75}
              className="py-3 mt-2 border rounded-pill border-mine-border"
            >
              <Text className="text-xs text-center font-outfit-semibold text-mine-white">
                Continue with Free
              </Text>
            </TouchableOpacity>

            {!isTrialEnded && onRestore ? (
              <TouchableOpacity
                onPress={onRestore}
                disabled={isActionBusy}
                activeOpacity={0.7}
                className="py-2 mt-1.5"
              >
                <Text className="text-xs text-center font-outfit-medium text-mine-muted">
                  {restoring ? "Checking Google Play..." : "Restore Purchases"}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}
