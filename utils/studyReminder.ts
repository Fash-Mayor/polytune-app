import type {
  LearningStats,
  StudyReminderPrefs,
  VocabItem,
} from "../types/learning";
import { getLocalDateString } from "./cloze";

export type StudyReminderPreset = {
  id: string;
  label: string;
  timeLabel: string;
  hour: number;
  minute: number;
};

export const STUDY_REMINDER_PRESETS: readonly StudyReminderPreset[] = [
  { id: "morning", label: "Morning", timeLabel: "9:00 AM", hour: 9, minute: 0 },
  { id: "afternoon", label: "Afternoon", timeLabel: "1:00 PM", hour: 13, minute: 0 },
  { id: "evening", label: "Evening", timeLabel: "7:00 PM", hour: 19, minute: 0 },
  { id: "night", label: "Night", timeLabel: "9:00 PM", hour: 21, minute: 0 },
] as const;

export const DEFAULT_STUDY_REMINDER_PREFS: StudyReminderPrefs = {
  enabled: false,
  hour: 19,
  minute: 0,
  promptDismissed: false,
};

export function formatReminderTime(hour: number, minute: number): string {
  const safeHour = ((Math.floor(hour) % 24) + 24) % 24;
  const safeMin = ((Math.floor(minute) % 60) + 60) % 60;
  const period = safeHour >= 12 ? "PM" : "AM";
  const displayHour = safeHour % 12 === 0 ? 12 : safeHour % 12;
  return `${displayHour}:${String(safeMin).padStart(2, "0")} ${period}`;
}

export type Time12HourParts = {
  hour12: number; // 1..12
  period: "AM" | "PM";
};

export function to12HourParts(hour24: number): Time12HourParts {
  const safeHour = ((Math.floor(hour24) % 24) + 24) % 24;
  const period: "AM" | "PM" = safeHour >= 12 ? "PM" : "AM";
  const hour12 = safeHour % 12 === 0 ? 12 : safeHour % 12;
  return { hour12, period };
}

export function to24Hour(hour12: number, period: "AM" | "PM"): number {
  const normalized = ((((Math.floor(hour12) - 1) % 12) + 12) % 12) + 1;
  if (period === "AM") {
    return normalized === 12 ? 0 : normalized;
  }
  return normalized === 12 ? 12 : normalized + 12;
}

export const STUDY_REMINDER_ROLLING_DAYS = 14;

export type ScheduledStudyReminderPlan = {
  fireDate: Date;
  title: string;
  subtitle: string;
  body: string;
  dueAtFireTime: number;
  isTomorrow: boolean;
  dayOffset: number;
  isPauseNotice?: boolean;
};

function countDueCardsBy(vocab: readonly VocabItem[], atMs: number): number {
  let count = 0;
  for (const card of vocab) {
    if (card.manuallyKnown) continue;
    const dueMs = Date.parse(card.dueAt);
    if (!Number.isFinite(dueMs) || dueMs <= atMs) {
      count += 1;
    }
  }
  return count;
}

const GENERAL_STUDY_COPY: readonly { title: string; body: string }[] = [
  {
    title: "Time to learn from a song",
    body: "Play a favorite track on PolyTune and pick up a few new words today.",
  },
  {
    title: "5 minutes of music study",
    body: "Open a Song Briefing or lyric breakdown to keep your ear sharp.",
  },
  {
    title: "Turn your playlist into practice",
    body: "Jump into PolyTune for a quick lyric session at your own pace.",
  },
] as const;

function buildReminderCopy(
  dueCount: number,
  effectiveStreak: number,
  fallbackIndex: number,
): { title: string; subtitle: string; body: string } {
  if (dueCount > 0 && effectiveStreak > 0) {
    return {
      title: "Your lyric flashcards are ready",
      subtitle: `${effectiveStreak}-day streak`,
      body: `${dueCount} lyric ${dueCount === 1 ? "card" : "cards"} from your playlist ${dueCount === 1 ? "is" : "are"} ready — keep your ${effectiveStreak}-day streak alive!`,
    };
  }
  if (dueCount > 0) {
    return {
      title: "Quick lyric review",
      subtitle: "Daily Study",
      body: `${dueCount} saved lyric ${dueCount === 1 ? "word is" : "words are"} due for spaced repetition practice.`,
    };
  }
  if (effectiveStreak > 0) {
    return {
      title: `Protect your ${effectiveStreak}-day streak`,
      subtitle: `${effectiveStreak}-day streak`,
      body: "Study a song or review a lyric card on PolyTune today to keep your streak going!",
    };
  }
  const fallback =
    GENERAL_STUDY_COPY[
      ((fallbackIndex % GENERAL_STUDY_COPY.length) +
        GENERAL_STUDY_COPY.length) %
        GENERAL_STUDY_COPY.length
    ]!;
  return {
    title: fallback.title,
    subtitle: "Daily Study",
    body: fallback.body,
  };
}

/**
 * Pure rolling daily reminder planner:
 * - Returns `[]` only when reminders are disabled.
 * - Always schedules `days` (default 14) local notifications at the user's
 *   exact selected `hour:minute` — even with 0 saved flashcards or 0 streak.
 * - Skips today ONLY if today's time is < 5s away OR the user already studied
 *   today with 0 cards due by today's slot.
 * - Refreshes forward every time the app opens or study state changes, and
 *   politely pauses after Day 14 if the app is unopened for two straight weeks.
 */
export function computeStudyReminderSchedule(params: {
  prefs: StudyReminderPrefs;
  vocab: readonly VocabItem[];
  stats: LearningStats;
  now?: Date;
  days?: number;
}): ScheduledStudyReminderPlan[] {
  const { prefs, vocab, stats } = params;
  if (!prefs.enabled) return [];

  const safeHour = ((Math.floor(prefs.hour) % 24) + 24) % 24;
  const safeMinute = ((Math.floor(prefs.minute) % 60) + 60) % 60;
  const now = params.now ?? new Date();
  const todayLocalStr = getLocalDateString(now);
  const studiedToday = stats.lastStudyDate === todayLocalStr;
  const activeVocab = vocab.filter((v) => !v.manuallyKnown);
  const totalDays = Math.max(
    1,
    Math.min(30, Math.floor(params.days ?? STUDY_REMINDER_ROLLING_DAYS)),
  );

  const todayCandidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    safeHour,
    safeMinute,
    0,
    0,
  );

  const dueToday = countDueCardsBy(activeVocab, todayCandidate.getTime());
  const todayInFuture = todayCandidate.getTime() > now.getTime() + 5_000;
  const includeToday = todayInFuture && !(studiedToday && dueToday === 0);
  const startOffset = includeToday ? 0 : 1;

  const plans: ScheduledStudyReminderPlan[] = [];

  for (let i = 0; i < totalDays; i += 1) {
    const dayOffset = startOffset + i;
    const fireDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + dayOffset,
      safeHour,
      safeMinute,
      0,
      0,
    );
    const dueCount = countDueCardsBy(activeVocab, fireDate.getTime());
    const effectiveStreak =
      dayOffset === 0 && !studiedToday
        ? stats.currentStreak
        : dayOffset === 1 && studiedToday
          ? Math.max(1, stats.currentStreak)
          : 0;

    if (i === totalDays - 1 && totalDays > 1) {
      plans.push({
        fireDate,
        title: "We'll pause reminders for now",
        subtitle: "Daily Study",
        body: "Open PolyTune whenever you're ready to jump back into learning languages through music.",
        dueAtFireTime: dueCount,
        isTomorrow: dayOffset === 1,
        dayOffset,
        isPauseNotice: true,
      });
      continue;
    }

    const copy = buildReminderCopy(dueCount, effectiveStreak, i);
    plans.push({
      fireDate,
      title: copy.title,
      subtitle: copy.subtitle,
      body: copy.body,
      dueAtFireTime: dueCount,
      isTomorrow: dayOffset === 1,
      dayOffset,
    });
  }

  return plans;
}

export function computeNextStudyReminder(params: {
  prefs: StudyReminderPrefs;
  vocab: readonly VocabItem[];
  stats: LearningStats;
  now?: Date;
}): ScheduledStudyReminderPlan | null {
  return computeStudyReminderSchedule(params)[0] ?? null;
}
