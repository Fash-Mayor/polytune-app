import React, { useCallback, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import * as Haptics from "expo-haptics";
import { useTheme } from "../../hooks/useTheme";
import { useLearning } from "../../hooks/useLearning";
import {
  LEARNER_LEVEL_META,
  LEARNER_LEVELS,
  LEVEL_UP_QUIZ_PASS_TARGET,
} from "../../utils/learnerLevel";
import type { LearnerLevel } from "../../types/learning";

type LearningLevelModalProps = {
  visible: boolean;
  onClose: () => void;
};

export function LearningLevelModal({
  visible,
  onClose,
}: LearningLevelModalProps) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { learnerLevel, levelQuizPasses, setLearnerLevel } = useLearning();
  const [busy, setBusy] = useState(false);

  const activeMeta = LEARNER_LEVEL_META[learnerLevel];
  const cappedPasses = Math.min(levelQuizPasses, LEVEL_UP_QUIZ_PASS_TARGET);
  const progressPercent = Math.round(
    (cappedPasses / LEVEL_UP_QUIZ_PASS_TARGET) * 100,
  );
  const readyToLevelUp =
    activeMeta.nextLevel !== null &&
    levelQuizPasses >= LEVEL_UP_QUIZ_PASS_TARGET;

  const commitLevelChange = useCallback(
    async (nextLevel: LearnerLevel) => {
      if (busy || nextLevel === learnerLevel) return;
      setBusy(true);
      try {
        await setLearnerLevel(nextLevel);
        void Haptics.selectionAsync().catch(() => {});
        posthog?.capture("Learning_Level_Changed", {
          from: learnerLevel,
          to: nextLevel,
          passesAtChange: levelQuizPasses,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, learnerLevel, levelQuizPasses, posthog, setLearnerLevel],
  );

  const handleSelectLevel = useCallback(
    (nextLevel: LearnerLevel) => {
      if (busy || nextLevel === learnerLevel) return;

      if (
        levelQuizPasses > 0 &&
        levelQuizPasses < LEVEL_UP_QUIZ_PASS_TARGET
      ) {
        const nextMeta = LEARNER_LEVEL_META[nextLevel];
        showAppAlert(
          `Switch to ${nextMeta.label} breakdowns?`,
          `Switching breakdown depth resets your current ${levelQuizPasses}/${LEVEL_UP_QUIZ_PASS_TARGET} milestone for ${activeMeta.label}. Future AI Deep Dives, Song Lessons, and Quizzes will adjust to ${nextMeta.label} depth.`,
          [
            { text: "Cancel", style: "cancel" },
            {
              text: `Switch to ${nextMeta.label}`,
              onPress: () => void commitLevelChange(nextLevel),
            },
          ],
        );
        return;
      }

      void commitLevelChange(nextLevel);
    },
    [
      activeMeta.label,
      busy,
      commitLevelChange,
      learnerLevel,
      levelQuizPasses,
    ],
  );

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
          paddingTop: insets.top + 16,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View
          className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card"
          style={{ maxHeight: "88%" }}
        >
          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-9 h-9 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="stairs-up"
                  size={19}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Study Breakdown Depth
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  Controls AI depth for Deep Dives, Song Lessons & Quizzes
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Study Breakdown Depth"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 24 }}
            showsVerticalScrollIndicator={false}
          >
            {/* 0/30 Study Breakdown Depth Card */}
            <View className="p-4 mb-5 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
                  {activeMeta.nextLevel
                    ? `${activeMeta.label} Study Depth`
                    : "Deepest Breakdown Mode"}
                </Text>
                <Text
                  className="text-xs font-outfit-bold"
                  style={{ color: accentColor }}
                >
                  {activeMeta.nextLevel
                    ? `${cappedPasses} / ${LEVEL_UP_QUIZ_PASS_TARGET}`
                    : `${levelQuizPasses} passed`}
                </Text>
              </View>

              {activeMeta.nextLevel ? (
                <>
                  <View className="h-2.5 mt-2.5 overflow-hidden rounded-full bg-mine-card">
                    <View
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(progressPercent, cappedPasses > 0 ? 3 : 0)}%`,
                        backgroundColor: readyToLevelUp
                          ? "#10B981"
                          : accentColor,
                      }}
                    />
                  </View>
                  <Text className="mt-2 text-xs leading-4 font-sans text-mine-muted">
                    {readyToLevelUp
                      ? `You've mastered ${LEVEL_UP_QUIZ_PASS_TARGET} ${activeMeta.label} song lessons — ready to unlock ${activeMeta.nextUnlockSummary}.`
                      : `Pass ${LEVEL_UP_QUIZ_PASS_TARGET} ${activeMeta.label} song quizzes (≥80%) as a milestone to unlock ${activeMeta.nextUnlockSummary}. You can adjust breakdown depth anytime.`}
                  </Text>
                </>
              ) : (
                <Text className="mt-2 text-xs leading-4 font-sans text-mine-muted">
                  You’re using PolyTune’s deepest breakdown mode — Deep Dives
                  and quizzes focus on idioms, poetic imagery, slang, and
                  cultural nuance.
                </Text>
              )}

              {readyToLevelUp && activeMeta.nextLevel ? (
                <TouchableOpacity
                  onPress={() => void commitLevelChange(activeMeta.nextLevel!)}
                  disabled={busy}
                  activeOpacity={0.85}
                  className="flex-row items-center justify-center py-3 mt-3 rounded-xl"
                  style={{ backgroundColor: "#10B981" }}
                >
                  <MaterialCommunityIcons
                    name="arrow-up-bold-circle-outline"
                    size={17}
                    color="#0B0B0C"
                  />
                  <Text className="ml-1.5 text-xs font-outfit-bold text-[#0B0B0C]">
                    Unlock {LEARNER_LEVEL_META[activeMeta.nextLevel].label}{" "}
                    Breakdowns →
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Level Options */}
            <Text className="mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
              Breakdown Depth
            </Text>
            <View className="gap-2.5">
              {LEARNER_LEVELS.map((levelId) => {
                const meta = LEARNER_LEVEL_META[levelId];
                const selected = learnerLevel === levelId;

                return (
                  <TouchableOpacity
                    key={levelId}
                    onPress={() => handleSelectLevel(levelId)}
                    disabled={busy}
                    activeOpacity={0.82}
                    className="flex-row items-start p-4 border rounded-2xl"
                    style={{
                      borderColor: selected ? accentColor : "#3F3F46",
                      backgroundColor: selected
                        ? `${accentColor}1C`
                        : "#1E1E1E",
                    }}
                  >
                    <View className="flex-1 pr-3">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-sm font-outfit-bold text-mine-white">
                          {meta.label}
                        </Text>
                        <View
                          className="px-2 py-0.5 rounded-md"
                          style={{
                            backgroundColor: selected
                              ? `${accentColor}2A`
                              : "#2A2A2A",
                          }}
                        >
                          <Text
                            className="text-[10px] font-outfit-bold"
                            style={{
                              color: selected ? accentColor : "#A1A1AA",
                            }}
                          >
                            {meta.cefrRange}
                          </Text>
                        </View>
                      </View>
                      <Text className="mt-1 text-xs leading-4 font-sans text-mine-muted">
                        {meta.description}
                      </Text>
                    </View>

                    {selected ? (
                      <MaterialCommunityIcons
                        name="check-circle"
                        size={20}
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
        </View>
      </View>
    </Modal>
  );
}
