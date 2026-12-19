import React, { useCallback, useMemo, useState } from "react";
import {
  Linking,
  Modal,
  Pressable,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { showAppAlert } from "../../utils/appAlert";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { useTheme } from "../../hooks/useTheme";
import { usePreferences } from "../../hooks/usePreferences";
import { useLearning } from "../../hooks/useLearning";
import { ReminderService } from "../../services/reminderService";
import {
  computeNextStudyReminder,
  formatReminderTime,
  STUDY_REMINDER_PRESETS,
} from "../../utils/studyReminder";

type StudyReminderModalProps = {
  visible: boolean;
  onClose: () => void;
};

export function StudyReminderModal({
  visible,
  onClose,
}: StudyReminderModalProps) {
  const { accentColor } = useTheme();
  const insets = useSafeAreaInsets();
  const posthog = usePostHog();
  const { studyReminder, setStudyReminder } = usePreferences();
  const { vocab, stats } = useLearning();
  const [busy, setBusy] = useState(false);

  const nextPlan = useMemo(
    () =>
      computeNextStudyReminder({
        prefs: studyReminder,
        vocab,
        stats,
      }),
    [studyReminder, vocab, stats],
  );

  const handleToggleEnabled = useCallback(
    async (nextEnabled: boolean) => {
      if (busy) return;
      setBusy(true);
      try {
        if (!nextEnabled) {
          setStudyReminder({ enabled: false });
          await ReminderService.cancelStudyReminders();
          posthog?.capture("Study_Reminder_Toggled", { enabled: false });
          return;
        }

        const granted = await ReminderService.requestPermission();
        if (!granted) {
          showAppAlert(
            "Notifications Disabled",
            "Allow notifications for PolyTune in your device Settings to receive gentle flashcard reminders.",
            [
              { text: "Not Now", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => void Linking.openSettings(),
              },
            ],
          );
          return;
        }

        const updatedPrefs = {
          ...studyReminder,
          enabled: true,
          promptDismissed: true,
        };
        setStudyReminder({ enabled: true, promptDismissed: true });
        await ReminderService.syncStudyReminderNotification({
          prefs: updatedPrefs,
          vocab,
          stats,
        });
        posthog?.capture("Study_Reminder_Toggled", {
          enabled: true,
          hour: updatedPrefs.hour,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, studyReminder, setStudyReminder, vocab, stats, posthog],
  );

  const handlePickPreset = useCallback(
    async (hour: number, minute: number) => {
      const updated = { ...studyReminder, hour, minute };
      setStudyReminder({ hour, minute });
      if (updated.enabled) {
        await ReminderService.syncStudyReminderNotification({
          prefs: updated,
          vocab,
          stats,
        });
      }
    },
    [studyReminder, setStudyReminder, vocab, stats],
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
        className="justify-end flex-1 bg-black/75"
        style={{
          paddingHorizontal: 12,
          paddingBottom: Math.max(insets.bottom + 12, 20),
        }}
      >
        <Pressable className="flex-1" onPress={onClose} />

        <View className="w-full overflow-hidden border rounded-3xl border-mine-border bg-mine-card">
          {/* Header */}
          <View className="flex-row items-center justify-between px-5 pt-5 pb-3 border-b border-mine-border">
            <View className="flex-row items-center flex-1 pr-2">
              <View
                className="items-center justify-center w-9 h-9 mr-3 rounded-full"
                style={{ backgroundColor: `${accentColor}22` }}
              >
                <MaterialCommunityIcons
                  name="bell-ring-outline"
                  size={19}
                  color={accentColor}
                />
              </View>
              <View className="flex-1">
                <Text className="text-base font-outfit-bold text-mine-white">
                  Study Reminders
                </Text>
                <Text className="text-xs font-sans text-mine-muted">
                  Smart nudges that never nags once you're caught up
                </Text>
              </View>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="items-center justify-center border rounded-full w-9 h-9 border-mine-border bg-mine-input"
              accessibilityLabel="Close Study Reminders"
            >
              <MaterialCommunityIcons name="close" size={18} color="#A1A1AA" />
            </TouchableOpacity>
          </View>

          <View className="p-5">
            {/* Master Toggle */}
            <View className="flex-row items-center justify-between p-4 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-1 pr-3">
                <Text className="text-sm font-outfit-bold text-mine-white">
                  Daily Flashcard Nudge
                </Text>
                {/* <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                  Only fires when cards are due or your streak is at risk
                </Text> */}
              </View>
              <Switch
                value={studyReminder.enabled}
                disabled={busy}
                onValueChange={(val) => void handleToggleEnabled(val)}
                trackColor={{ false: "#3F3F46", true: `${accentColor}88` }}
                thumbColor={studyReminder.enabled ? accentColor : "#E4E4E7"}
              />
            </View>

            {/* Time Presets */}
            <Text className="mt-5 mb-2.5 text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
              Preferred Reminder Time
            </Text>
            <View className="flex-row flex-wrap gap-2.5">
              {STUDY_REMINDER_PRESETS.map((preset) => {
                const selected =
                  studyReminder.hour === preset.hour &&
                  studyReminder.minute === preset.minute;
                return (
                  <TouchableOpacity
                    key={preset.id}
                    onPress={() =>
                      void handlePickPreset(preset.hour, preset.minute)
                    }
                    activeOpacity={0.8}
                    className="w-[48%] p-3.5 border rounded-2xl"
                    style={{
                      borderColor: selected ? accentColor : "#3F3F46",
                      backgroundColor: selected ? `${accentColor}1E` : "#1E1E1E",
                    }}
                  >
                    <Text
                      className="text-xs font-outfit-semibold"
                      style={{ color: selected ? accentColor : "#A1A1AA" }}
                    >
                      {preset.label}
                    </Text>
                    <Text className="mt-0.5 text-base font-outfit-bold text-mine-white">
                      {preset.timeLabel}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Live Next-Reminder Preview */}
            <View className="p-3.5 mt-5 border rounded-2xl border-mine-border bg-mine-bg">
              <View className="flex-row items-center gap-1.5">
                <MaterialCommunityIcons
                  name={
                    studyReminder.enabled
                      ? "calendar-clock"
                      : "bell-off-outline"
                  }
                  size={15}
                  color={studyReminder.enabled ? accentColor : "#71717A"}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.85}
                  textBreakStrategy="simple"
                  className="flex-1 text-xs font-outfit-bold text-mine-white"
                  style={{ includeFontPadding: false }}
                >
                  {!studyReminder.enabled
                    ? "Reminders are currently off"
                    : nextPlan
                      ? `Next nudge: ${nextPlan.isTomorrow ? "Tomorrow" : "Today"} at ${formatReminderTime(studyReminder.hour, studyReminder.minute)}`
                      : "All caught up for now"}
                </Text>
              </View>
              <Text className="mt-1 text-xs leading-4 font-sans text-mine-muted">
                {!studyReminder.enabled
                  ? "Turn on reminders to protect your streak when lyric flashcards come due."
                  : nextPlan
                    ? `“${nextPlan.body}”`
                    : "Save a few lyric flashcards and PolyTune will automatically schedule your next gentle reminder."}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
