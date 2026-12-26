import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import type {
  LearningStats,
  StudyReminderPrefs,
  VocabItem,
} from "../types/learning";
import {
  computeNextStudyReminder,
  type ScheduledStudyReminderPlan,
} from "../utils/studyReminder";
import { computeTrialAlertSchedule } from "../utils/trialAlerts";

export const STUDY_REMINDER_CHANNEL_ID = "study-reminders";
export const TRIAL_ALERTS_CHANNEL_ID = "trial-alerts";
export const TRIAL_ENDING_DATA_KIND = "polytune_trial_ending";
export const TRIAL_ENDING_ACTION = "open_encore_plans";
const STUDY_REMINDER_DATA_KIND = "polytune_study_reminder";
const TRIAL_NOTIF_PROMPTED_KEY = "@polytune:trial_notif_prompted";

let handlerConfigured = false;
let trialSyncChain: Promise<void> = Promise.resolve();
let latestTrialSyncSeq = 0;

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
          shouldPlaySound: false,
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
    await Notifications.setNotificationChannelAsync(STUDY_REMINDER_CHANNEL_ID, {
      name: "Study Reminders",
      description: "Gentle daily nudges when lyric flashcards are due.",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#22C55E",
      vibrationPattern: [0, 180],
    });
  } catch (e) {
    console.warn("[REMINDER] Could not set Android notification channel:", e);
  }
}

async function ensureTrialAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  try {
    await Notifications.setNotificationChannelAsync(TRIAL_ALERTS_CHANNEL_ID, {
      name: "Trial & Membership",
      description: "Reminders before your PolyTune Encore free trial ends.",
      importance: Notifications.AndroidImportance.DEFAULT,
      lightColor: "#22C55E",
      vibrationPattern: [0, 180],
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

  async cancelStudyReminders(): Promise<void> {
    if (Platform.OS === "web") return;
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter(
            (req) => req.content?.data?.kind === STUDY_REMINDER_DATA_KIND,
          )
          .map((req) =>
            Notifications.cancelScheduledNotificationAsync(req.identifier),
          ),
      );
    } catch (e) {
      console.warn("[REMINDER] Could not cancel prior study reminders:", e);
    }
  },

  async syncStudyReminderNotification(params: {
    prefs: StudyReminderPrefs;
    vocab: readonly VocabItem[];
    stats: LearningStats;
  }): Promise<ScheduledStudyReminderPlan | null> {
    if (Platform.OS === "web") return null;
    ensureNotificationHandler();

    await this.cancelStudyReminders();

    if (!params.prefs.enabled) {
      return null;
    }

    const granted = await this.hasPermission();
    if (!granted) {
      return null;
    }

    const plan = computeNextStudyReminder(params);
    if (!plan) {
      return null;
    }

    try {
      await ensureAndroidChannel();
      await Notifications.scheduleNotificationAsync({
        content: {
          title: plan.title,
          body: plan.body,
          data: {
            kind: STUDY_REMINDER_DATA_KIND,
            route: "/learn",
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
      return plan;
    } catch (e) {
      console.warn("[REMINDER] Failed to schedule local reminder:", e);
      return null;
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
              body: plan.body,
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
