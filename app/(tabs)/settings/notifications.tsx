import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Linking,
  Platform,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { AppIcon } from "../../../components/ui/AppIcon";
import { useIsFocused } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { usePostHog } from "posthog-react-native";
import { SettingsSection } from "../../../components/settings/SettingsSection";
import { SettingsSubHeader } from "../../../components/settings/SettingsSubHeader";
import { ScrollTimePicker } from "../../../components/settings/ScrollTimePicker";
import { NotificationAccessDisclosureModal } from "../../../components/now-playing/NotificationAccessDisclosureModal";
import { showAppAlert } from "../../../utils/appAlert";
import { useTheme } from "../../../hooks/useTheme";
import { usePreferences } from "../../../hooks/usePreferences";
import { useLearning } from "../../../hooks/useLearning";
import { ReminderService } from "../../../services/reminderService";
import {
  computeNextStudyReminder,
  formatReminderTime,
  STUDY_REMINDER_PRESETS,
} from "../../../utils/studyReminder";
import {
  canScheduleExactAlarms,
  isNotificationAccessEnabled,
  openExactAlarmSettings,
  openNotificationAccessSettings,
} from "../../../modules/expo-ambient-listener";

export default function NotificationsSettingsScreen() {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const posthog = usePostHog();
  const { accentColor, colors, isDiscoMode } = useTheme();
  const notifColor = isDiscoMode ? "#22C55E" : accentColor;
  const notifColorRef = useRef(notifColor);
  notifColorRef.current = notifColor;
  const {
    studyReminder,
    setStudyReminder,
    autoDetectEnabled,
    setAutoDetectEnabled,
  } = usePreferences();
  const { vocab, stats } = useLearning();

  const [busy, setBusy] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);
  const [testSentNotice, setTestSentNotice] = useState(false);
  const [isDraggingTimePicker, setIsDraggingTimePicker] = useState(false);
  const [hasNotificationAccess, setHasNotificationAccess] = useState(false);
  const [permissionChecked, setPermissionChecked] = useState(false);
  const [exactAlarmsAllowed, setExactAlarmsAllowed] = useState(
    Platform.OS !== "android",
  );
  const prevExactAlarmsRef = useRef<boolean | null>(null);
  const [showDisclosure, setShowDisclosure] = useState(false);
  const testNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSyncRef = useRef<{
    prefs: typeof studyReminder;
    vocab: typeof vocab;
    stats: typeof stats;
  } | null>(null);

  const flushPendingSync = useCallback(() => {
    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    const pending = pendingSyncRef.current;
    pendingSyncRef.current = null;
    if (pending && pending.prefs.enabled) {
      void ReminderService.syncStudyReminderNotification({
        ...pending,
        accentColor: notifColorRef.current,
      });
    }
  }, []);

  useEffect(() => {
    if (!isFocused) {
      flushPendingSync();
    }
  }, [isFocused, flushPendingSync]);

  useEffect(() => {
    return () => {
      flushPendingSync();
      if (testNoticeTimerRef.current) {
        clearTimeout(testNoticeTimerRef.current);
      }
    };
  }, [flushPendingSync]);

  const checkNotificationAccess = useCallback(async () => {
    try {
      const [granted, exact] = await Promise.all([
        isNotificationAccessEnabled(),
        Platform.OS === "android"
          ? canScheduleExactAlarms()
          : Promise.resolve(true),
      ]);
      setHasNotificationAccess(granted);
      const justGrantedExact = prevExactAlarmsRef.current === false && exact;
      prevExactAlarmsRef.current = exact;
      setExactAlarmsAllowed(exact);
      if (justGrantedExact && studyReminder.enabled) {
        void ReminderService.syncStudyReminderNotification({
          prefs: studyReminder,
          vocab,
          stats,
          accentColor: notifColorRef.current,
        });
      }
    } catch {
      // Leave prior state intact on transient native bridge error.
    } finally {
      setPermissionChecked(true);
    }
  }, [studyReminder, vocab, stats]);

  useEffect(() => {
    if (isFocused) {
      void checkNotificationAccess();
    }
  }, [isFocused, checkNotificationAccess]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void checkNotificationAccess();
      }
    });
    return () => sub.remove();
  }, [checkNotificationAccess]);

  const nextPlan = useMemo(
    () =>
      computeNextStudyReminder({
        prefs: studyReminder,
        vocab,
        stats,
      }),
    [studyReminder, vocab, stats],
  );

  const handleToggleReminders = useCallback(
    async (nextEnabled: boolean) => {
      if (busy) return;
      setBusy(true);
      try {
        if (!nextEnabled) {
          if (syncTimerRef.current) {
            clearTimeout(syncTimerRef.current);
            syncTimerRef.current = null;
          }
          pendingSyncRef.current = null;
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
          accentColor: notifColor,
        });
        posthog?.capture("Study_Reminder_Toggled", {
          enabled: true,
          hour: updatedPrefs.hour,
          minute: updatedPrefs.minute,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, studyReminder, setStudyReminder, vocab, stats, notifColor, posthog],
  );

  const handleTimeChange = useCallback(
    (hour: number, minute: number) => {
      const updated = { ...studyReminder, hour, minute };
      setStudyReminder({ hour, minute });
      if (updated.enabled) {
        pendingSyncRef.current = { prefs: updated, vocab, stats };
        if (syncTimerRef.current) {
          clearTimeout(syncTimerRef.current);
        }
        syncTimerRef.current = setTimeout(() => {
          syncTimerRef.current = null;
          const pending = pendingSyncRef.current;
          pendingSyncRef.current = null;
          if (pending && pending.prefs.enabled) {
            void ReminderService.syncStudyReminderNotification({
              ...pending,
              accentColor: notifColorRef.current,
            });
          }
        }, 250);
      }
    },
    [studyReminder, setStudyReminder, vocab, stats],
  );

  const handleSendTestNotification = useCallback(async () => {
    if (testingNotif) return;
    setTestingNotif(true);
    try {
      const sent = await ReminderService.sendTestStudyReminder(notifColor);
      if (!sent) {
        showAppAlert(
          "Notifications Disabled",
          "Allow notifications for PolyTune in your device Settings to test daily reminders.",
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
      setTestSentNotice(true);
      if (testNoticeTimerRef.current) {
        clearTimeout(testNoticeTimerRef.current);
      }
      testNoticeTimerRef.current = setTimeout(() => {
        testNoticeTimerRef.current = null;
        setTestSentNotice(false);
      }, 4_500);
    } finally {
      setTestingNotif(false);
    }
  }, [testingNotif, notifColor]);

  const handleToggleAutoDetect = useCallback(
    (nextEnabled: boolean) => {
      if (!nextEnabled) {
        setAutoDetectEnabled(false);
        return;
      }
      setAutoDetectEnabled(true);
      if (!hasNotificationAccess) {
        setShowDisclosure(true);
      }
    },
    [hasNotificationAccess, setAutoDetectEnabled],
  );

  return (
    <View className="flex-1 bg-mine-bg">
      <ScrollView
        className="flex-1 bg-mine-bg"
        scrollEnabled={!isDraggingTimePicker}
        nestedScrollEnabled
        contentContainerStyle={{
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 36,
          paddingHorizontal: 20,
        }}
        showsVerticalScrollIndicator={false}
      >
        <SettingsSubHeader
          title="Notifications & Reminders"
          description="Manage daily study nudges and music auto-detection."
        />

        {/* Section 1: Study Reminders */}
        <SettingsSection
          icon="bell-ring-outline"
          title="Study Reminders"
          description="Smart nudges that never nag once you're caught up."
          accentColor={accentColor}
        >
          <View className="flex-row items-center justify-between p-4 border rounded-2xl border-mine-border bg-mine-bg">
            <View className="flex-1 pr-3">
              <Text className="text-sm font-outfit-bold text-mine-white">
                Daily Flashcard Nudge
              </Text>
              <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                Only fires when cards are due or your streak is at risk
              </Text>
            </View>
            <Switch
              value={studyReminder.enabled}
              disabled={busy}
              onValueChange={(val) => void handleToggleReminders(val)}
              trackColor={{ false: colors.border, true: `${accentColor}88` }}
              thumbColor={studyReminder.enabled ? accentColor : "#E4E4E7"}
            />
          </View>

          <View className="flex-row items-center justify-between mt-5 mb-2.5">
            <Text className="text-xs tracking-wider uppercase font-outfit-bold text-mine-muted">
              Reminder Time
            </Text>
            <View
              className="px-2.5 py-0.5 border rounded-full"
              style={{
                backgroundColor: `${accentColor}1E`,
                borderColor: `${accentColor}55`,
              }}
            >
              <Text
                className="text-xs font-outfit-bold"
                style={{ color: accentColor, includeFontPadding: false }}
              >
                {formatReminderTime(studyReminder.hour, studyReminder.minute)}
              </Text>
            </View>
          </View>

          <ScrollTimePicker
            hour={studyReminder.hour}
            minute={studyReminder.minute}
            accentColor={accentColor}
            onChange={handleTimeChange}
            onDragStateChange={setIsDraggingTimePicker}
          />

          <View className="flex-row gap-2 mt-3">
            {STUDY_REMINDER_PRESETS.map((preset) => {
              const selected =
                studyReminder.hour === preset.hour &&
                studyReminder.minute === preset.minute;
              return (
                <TouchableOpacity
                  key={preset.id}
                  onPress={() => handleTimeChange(preset.hour, preset.minute)}
                  activeOpacity={0.8}
                  className="items-center flex-1 px-1 py-2 border rounded-xl"
                  style={{
                    borderColor: selected ? accentColor : colors.border,
                    backgroundColor: selected
                      ? `${accentColor}1E`
                      : colors.surface,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    className="text-[10px] font-outfit-semibold"
                    style={{
                      color: selected ? accentColor : colors.muted,
                      includeFontPadding: false,
                    }}
                  >
                    {preset.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="mt-0.5 text-xs font-outfit-bold text-mine-white"
                    style={{ includeFontPadding: false }}
                  >
                    {preset.timeLabel.replace(":00 ", " ")}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View className="p-3.5 mt-4 border rounded-2xl border-mine-border bg-mine-bg">
            <View className="flex-row items-center gap-1.5">
              <AppIcon
                name={
                  studyReminder.enabled ? "calendar-clock" : "bell-off-outline"
                }
                size={15}
                color={studyReminder.enabled ? accentColor : colors.dim}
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
                    : `Scheduled daily at ${formatReminderTime(studyReminder.hour, studyReminder.minute)}`}
              </Text>
            </View>
            <Text className="mt-1 text-xs leading-4 font-sans text-mine-muted">
              {!studyReminder.enabled
                ? "Turn on reminders to get a daily study nudge right at your chosen time."
                : nextPlan
                  ? `“${nextPlan.body}”`
                  : "PolyTune will notify you every day at your chosen time."}
            </Text>
            {/* {studyReminder.enabled ? (
              <Text className="mt-1.5 text-[11px] leading-4 font-sans text-mine-dim">
                Rolls forward automatically for 14 days whenever you open the app.
                Android may shift delivery by a few minutes in battery-saving mode.
              </Text>
            ) : null} */}
          </View>

          {Platform.OS === "android" && studyReminder.enabled ? (
            exactAlarmsAllowed ? (
              <View
                className="flex-row items-center px-3.5 py-2.5 mt-3 border rounded-2xl"
                style={{
                  borderColor: `${accentColor}55`,
                  backgroundColor: `${accentColor}14`,
                }}
              >
                <AppIcon
                  name="check-circle-outline"
                  size={16}
                  color={accentColor}
                />
                <Text className="flex-1 ml-2 text-xs font-outfit-semibold text-mine-white">
                  Exact timing active — reminders fire on the exact minute.
                </Text>
              </View>
            ) : (
              <View className="p-3.5 mt-3 border rounded-2xl border-mine-border bg-mine-bg">
                <TouchableOpacity
                  onPress={() => void openExactAlarmSettings()}
                  activeOpacity={0.82}
                  className="flex-row items-center justify-center px-4 py-2.5 border rounded-pill border-mine-border bg-mine-input"
                  accessibilityRole="button"
                  accessibilityLabel="Allow exact reminder timing on Android 12 or newer"
                >
                  <AppIcon
                    name="clock-outline"
                    size={16}
                    color={accentColor}
                  />
                  <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                    Allow Exact Timing (Android 12+)
                  </Text>
                </TouchableOpacity>
                <Text className="mt-2 text-[11px] leading-4 text-center font-sans text-mine-dim">
                  Optional: prevents Android Doze mode from delaying reminders by a
                  few minutes.
                </Text>
              </View>
            )
          ) : null}

          <TouchableOpacity
            onPress={() => void handleSendTestNotification()}
            disabled={testingNotif}
            activeOpacity={0.82}
            className="flex-row items-center justify-center px-4 py-3 mt-3 border rounded-pill border-mine-border bg-mine-input"
            style={{ opacity: testingNotif ? 0.65 : 1 }}
            accessibilityRole="button"
            accessibilityLabel="Send a test notification in 3 seconds"
          >
            <AppIcon
              name={testSentNotice ? "check-circle-outline" : "bell-check-outline"}
              size={17}
              color={accentColor}
            />
            <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
              {testingNotif
                ? "Sending test notification..."
                : testSentNotice
                  ? "Test notification arrives in ~3 seconds"
                  : "Send Test Notification (3s)"}
            </Text>
          </TouchableOpacity>
        </SettingsSection>

        {/* Section 2: Music Auto-Detect (Notification Access) */}
        <SettingsSection
          icon="headphones"
          title="Music Auto-Detect"
          description="Control whether PolyTune automatically detects songs from your music player."
          accentColor={accentColor}
        >
          <View className="flex-row items-center justify-between px-4 py-3 mb-3 border rounded-2xl border-mine-border bg-mine-bg">
            <Text className="text-xs font-outfit-semibold text-mine-muted">
              Android Notification Access
            </Text>
            <View
              className="px-2.5 py-0.5 border rounded-full"
              style={
                hasNotificationAccess
                  ? {
                      borderColor: `${accentColor}66`,
                      backgroundColor: `${accentColor}1E`,
                    }
                  : {
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                    }
              }
            >
              <Text
                className="text-[11px] font-outfit-bold"
                style={{
                  color: hasNotificationAccess ? accentColor : colors.muted,
                  includeFontPadding: false,
                }}
              >
                {!permissionChecked
                  ? "Checking..."
                  : hasNotificationAccess
                    ? "Granted"
                    : "Not granted"}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center justify-between p-4 border rounded-2xl border-mine-border bg-mine-bg">
            <View className="flex-1 pr-3">
              <Text className="text-sm font-outfit-bold text-mine-white">
                Auto-Detect Playing Songs
              </Text>
              <Text className="mt-0.5 text-xs font-sans text-mine-muted">
                Pause this anytime to switch Now Playing to manual search
              </Text>
            </View>
            <Switch
              value={hasNotificationAccess && autoDetectEnabled}
              onValueChange={handleToggleAutoDetect}
              trackColor={{ false: colors.border, true: `${accentColor}88` }}
              thumbColor={
                hasNotificationAccess && autoDetectEnabled
                  ? accentColor
                  : "#E4E4E7"
              }
            />
          </View>

          <Text className="mt-3 text-xs leading-5 font-sans text-mine-muted">
            PolyTune only reads active music controls — never chats, emails, or
            audio. Android requires flipping the OS-level toggle in system
            Settings to fully grant or revoke Notification Access.
          </Text>

          {hasNotificationAccess ? (
            <TouchableOpacity
              onPress={() => void openNotificationAccessSettings()}
              activeOpacity={0.82}
              className="flex-row items-center justify-center px-4 py-3.5 mt-4 border rounded-pill border-mine-border bg-mine-input"
              accessibilityRole="button"
              accessibilityLabel="Manage or revoke Android Notification Access"
            >
              <AppIcon
                name="shield-account-outline"
                size={18}
                color={colors.text}
              />
              <Text className="ml-2 text-xs font-outfit-semibold text-mine-white">
                Manage / Revoke in Android Settings
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={() => setShowDisclosure(true)}
              activeOpacity={0.85}
              className="flex-row items-center justify-center px-4 py-3.5 mt-4 rounded-pill"
              style={{ backgroundColor: accentColor }}
              accessibilityRole="button"
              accessibilityLabel="Enable Android Notification Access"
            >
              <AppIcon
                name="headphones"
                size={18}
                color={colors.onAccent}
              />
              <Text
                className="ml-2 text-xs font-outfit-bold"
                style={{ color: colors.onAccent }}
              >
                Enable Notification Access
              </Text>
            </TouchableOpacity>
          )}
        </SettingsSection>
      </ScrollView>

      <NotificationAccessDisclosureModal
        visible={showDisclosure}
        onClose={() => setShowDisclosure(false)}
        onContinue={() => {
          setShowDisclosure(false);
          setAutoDetectEnabled(true);
          void openNotificationAccessSettings();
        }}
      />
    </View>
  );
}
