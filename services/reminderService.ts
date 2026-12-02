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

export const STUDY_REMINDER_CHANNEL_ID = "study-reminders";
const STUDY_REMINDER_DATA_KIND = "polytune_study_reminder";

let handlerConfigured = false;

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
};
