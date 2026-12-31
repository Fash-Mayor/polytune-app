import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type {
  LearningStats,
  StudyReminderPrefs,
  VocabItem,
} from "../types/learning";
import {
  computeStudyReminderSchedule,
  type ScheduledStudyReminderPlan,
} from "../utils/studyReminder";
import { computeTrialAlertSchedule } from "../utils/trialAlerts";

export const STUDY_REMINDER_CHANNEL_ID = "study-reminders-v2";
export const TRIAL_ALERTS_CHANNEL_ID = "trial-alerts-v2";
const LEGACY_STUDY_CHANNEL_ID = "study-reminders";
const LEGACY_TRIAL_CHANNEL_ID = "trial-alerts";
export const TRIAL_ENDING_DATA_KIND = "polytune_trial_ending";
export const TRIAL_ENDING_ACTION = "open_encore_plans";
const STUDY_REMINDER_DATA_KIND = "polytune_study_reminder";
const STUDY_REMINDER_TEST_KIND = "polytune_study_reminder_test";
const TRIAL_NOTIF_PROMPTED_KEY = "@polytune:trial_notif_prompted";
const DEFAULT_NOTIF_COLOR = "#22C55E";

let handlerConfigured = false;
let legacyStudyChannelCleaned = false;
let legacyTrialChannelCleaned = false;
let studySyncChain: Promise<void> = Promise.resolve();
let latestStudySyncSeq = 0;
let trialSyncChain: Promise<void> = Promise.resolve();
let latestTrialSyncSeq = 0;

async function cancelStudyRemindersInternal(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((req) => req.content?.data?.kind === STUDY_REMINDER_DATA_KIND)
        .map((req) =>
          Notifications.cancelScheduledNotificationAsync(req.identifier),
        ),
    );
  } catch (e) {
    console.warn("[REMINDER] Could not cancel prior study reminders:", e);
  }
}

async function cancelTrialEndingNotificationsInternal(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(
      scheduled
        .filter((req) => req.content?.data?.kind === TRIAL_ENDING_DATA_KIND)
        .map((req) =>
          Notifications.cancelScheduledNotificationAsync(req.identifier),
        ),
    );
  } catch (e) {
    console.warn("[REMINDER] Could not cancel prior trial alerts:", e);
  }
}

function ensureNotificationHandler(): void {
  if (handlerConfigured) return;
  try {
    if (typeof Notifications.setNotificationHandler === "function") {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });
    }
    handlerConfigured = true;
  } catch {
    // Ignore on unsupported environments (e.g. web/tests).
  }
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    if (!legacyStudyChannelCleaned) {
      legacyStudyChannelCleaned = true;
      await Notifications.deleteNotificationChannelAsync(
        LEGACY_STUDY_CHANNEL_ID,
      ).catch(() => {});
    }
    await Notifications.setNotificationChannelAsync(STUDY_REMINDER_CHANNEL_ID, {
      name: "Study Reminders",
      description: "Daily nudges to keep learning languages through music.",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      enableVibrate: true,
      vibrationPattern: [0, 180, 100, 180],
      lightColor: DEFAULT_NOTIF_COLOR,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  } catch (e) {
    console.warn("[REMINDER] Could not set Android notification channel:", e);
  }
}

async function ensureTrialAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    if (!legacyTrialChannelCleaned) {
      legacyTrialChannelCleaned = true;
      await Notifications.deleteNotificationChannelAsync(
        LEGACY_TRIAL_CHANNEL_ID,
      ).catch(() => {});
    }
    await Notifications.setNotificationChannelAsync(TRIAL_ALERTS_CHANNEL_ID, {
      name: "Trial & Membership",
      description: "Reminders before your PolyTune Encore free trial ends.",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
      enableVibrate: true,
      vibrationPattern: [0, 180, 100, 180],
      lightColor: DEFAULT_NOTIF_COLOR,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  } catch (e) {
    console.warn(
      "[REMINDER] Could not set Android trial alerts channel:",
      e,
    );
  }
}

export const ReminderService = {
  async requestPermission(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    ensureNotificationHandler();
    try {
      const current = await Notifications.getPermissionsAsync();
      if (current.granted) {
        await ensureAndroidChannel();
        return true;
      }
      const next = await Notifications.requestPermissionsAsync();
      if (next.granted) {
        await ensureAndroidChannel();
        return true;
      }
      return false;
    } catch (e) {
      console.warn("[REMINDER] Permission request failed:", e);
      return false;
    }
  },

  async hasPermission(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    try {
      const current = await Notifications.getPermissionsAsync();
      return Boolean(current.granted);
    } catch {
      return false;
    }
  },

  cancelStudyReminders(): Promise<void> {
    if (Platform.OS === "web") return Promise.resolve();
    const seq = ++latestStudySyncSeq;
    const run = async () => {
      if (seq !== latestStudySyncSeq) return;
      await cancelStudyRemindersInternal();
    };
    const next = studySyncChain.then(run, run);
    studySyncChain = next.catch(() => {});
    return next;
  },

  syncStudyReminderNotification(params: {
    prefs: StudyReminderPrefs;
    vocab: readonly VocabItem[];
    stats: LearningStats;
    accentColor?: string;
  }): Promise<ScheduledStudyReminderPlan | null> {
    if (Platform.OS === "web") return Promise.resolve(null);
    ensureNotificationHandler();

    const seq = ++latestStudySyncSeq;
    const run = async (): Promise<ScheduledStudyReminderPlan | null> => {
      if (seq !== latestStudySyncSeq) return null;

      await cancelStudyRemindersInternal();
      if (seq !== latestStudySyncSeq) return null;

      if (!params.prefs.enabled) {
        return null;
      }

      const granted = await this.hasPermission();
      if (seq !== latestStudySyncSeq || !granted) {
        return null;
      }

      const plans = computeStudyReminderSchedule(params);
      if (plans.length === 0) {
        return null;
      }

      try {
        await ensureAndroidChannel();
        if (seq !== latestStudySyncSeq) return null;

        const color = params.accentColor || DEFAULT_NOTIF_COLOR;
        for (const plan of plans) {
          if (seq !== latestStudySyncSeq) {
            await cancelStudyRemindersInternal();
            return null;
          }
          await Notifications.scheduleNotificationAsync({
            content: {
              title: plan.title,
              subtitle: plan.subtitle,
              body: plan.body,
              sound: "default",
              color,
              priority: Notifications.AndroidNotificationPriority.HIGH,
              autoDismiss: true,
              data: {
                kind: STUDY_REMINDER_DATA_KIND,
                route: "/learn",
                dayOffset: plan.dayOffset,
              },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: plan.fireDate,
              ...(Platform.OS === "android"
                ? { channelId: STUDY_REMINDER_CHANNEL_ID }
                : {}),
            },
          });
        }
        return plans[0] ?? null;
      } catch (e) {
        console.warn("[REMINDER] Failed to schedule local reminders:", e);
        return null;
      }
    };

    const next = studySyncChain.then(run, run);
    studySyncChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  },

  async sendTestStudyReminder(accentColor?: string): Promise<boolean> {
    if (Platform.OS === "web") return false;
    ensureNotificationHandler();

    const granted = await this.requestPermission();
    if (!granted) return false;

    try {
      await ensureAndroidChannel();
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "PolyTune reminders are working!",
          subtitle: "Test Notification",
          body: "You'll get your daily study nudge right at your chosen reminder time.",
          sound: "default",
          color: accentColor || DEFAULT_NOTIF_COLOR,
          priority: Notifications.AndroidNotificationPriority.HIGH,
          autoDismiss: true,
          data: {
            kind: STUDY_REMINDER_TEST_KIND,
            route: "/learn",
          },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 3,
          repeats: false,
          ...(Platform.OS === "android"
            ? { channelId: STUDY_REMINDER_CHANNEL_ID }
            : {}),
        },
      });
      return true;
    } catch (e) {
      console.warn("[REMINDER] Failed to schedule test notification:", e);
      return false;
    }
  },

  async requestPermissionOnceForTrial(): Promise<boolean> {
    if (Platform.OS === "web") return false;
    ensureNotificationHandler();
    try {
      if (await this.hasPermission()) {
        await ensureTrialAndroidChannel();
        return true;
      }
      const prompted = await AsyncStorage.getItem(TRIAL_NOTIF_PROMPTED_KEY);
      if (prompted === "1") {
        return false;
      }
      await AsyncStorage.setItem(TRIAL_NOTIF_PROMPTED_KEY, "1");
      const granted = await this.requestPermission();
      if (granted) {
        await ensureTrialAndroidChannel();
      }
      return granted;
    } catch (e) {
      console.warn("[REMINDER] Trial notification permission prompt failed:", e);
      return false;
    }
  },

  cancelTrialEndingNotifications(): Promise<void> {
    if (Platform.OS === "web") return Promise.resolve();
    const seq = ++latestTrialSyncSeq;
    const run = async () => {
      if (seq !== latestTrialSyncSeq) return;
      await cancelTrialEndingNotificationsInternal();
    };
    const next = trialSyncChain.then(run, run);
    trialSyncChain = next.catch(() => {});
    return next;
  },

  syncTrialEndingNotifications(params: {
    isTrialActive: boolean;
    isPaidPro: boolean;
    trialEndsAt: string | null;
  }): Promise<number> {
    if (Platform.OS === "web") return Promise.resolve(0);
    ensureNotificationHandler();

    const seq = ++latestTrialSyncSeq;
    const run = async (): Promise<number> => {
      if (seq !== latestTrialSyncSeq) return 0;

      await cancelTrialEndingNotificationsInternal();
      if (seq !== latestTrialSyncSeq) return 0;

      if (!params.isTrialActive || params.isPaidPro || !params.trialEndsAt) {
        return 0;
      }

      const granted = await this.hasPermission();
      if (seq !== latestTrialSyncSeq || !granted) {
        return 0;
      }

      const plans = computeTrialAlertSchedule({
        trialEndsAt: params.trialEndsAt,
      });
      if (plans.length === 0) {
        return 0;
      }

      try {
        await ensureTrialAndroidChannel();
        if (seq !== latestTrialSyncSeq) return 0;

        let scheduledCount = 0;
        for (const plan of plans) {
          if (seq !== latestTrialSyncSeq) {
            await cancelTrialEndingNotificationsInternal();
            return 0;
          }
          await Notifications.scheduleNotificationAsync({
            content: {
              title: plan.title,
              subtitle: "PolyTune Encore",
              body: plan.body,
              sound: "default",
              color: DEFAULT_NOTIF_COLOR,
              priority: Notifications.AndroidNotificationPriority.HIGH,
              autoDismiss: true,
              data: {
                kind: TRIAL_ENDING_DATA_KIND,
                checkpointId: plan.checkpointId,
                action: TRIAL_ENDING_ACTION,
              },
            },
            trigger: {
              type: Notifications.SchedulableTriggerInputTypes.DATE,
              date: plan.fireDate,
              ...(Platform.OS === "android"
                ? { channelId: TRIAL_ALERTS_CHANNEL_ID }
                : {}),
            },
          });
          scheduledCount += 1;
        }
        return scheduledCount;
      } catch (e) {
        console.warn("[REMINDER] Failed to schedule trial alerts:", e);
        return 0;
      }
    };

    const next = trialSyncChain.then(run, run);
    trialSyncChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  },
};
