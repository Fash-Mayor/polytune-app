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

export type ScheduledStudyReminderPlan = {
  fireDate: Date;
  title: string;
  body: string;
  dueAtFireTime: number;
  isTomorrow: boolean;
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

function buildReminderCopy(
  dueCount: number,
  currentStreak: number,
): { title: string; body: string } {
  if (dueCount > 0 && currentStreak > 0) {
    return {
      title: "Your lyric flashcards are ready",
      body: `${dueCount} lyric ${dueCount === 1 ? "card" : "cards"} from your playlist ${dueCount === 1 ? "is" : "are"} ready — keep your ${currentStreak}-day streak alive!`,
    };
  }
  if (dueCount > 0) {
    return {
      title: "Quick lyric review",
      body: `${dueCount} saved lyric ${dueCount === 1 ? "word is" : "words are"} due for spaced repetition practice.`,
    };
  }
  return {
    title: `Protect your ${currentStreak}-day streak`,
    body: "Study a song or review a lyric card on PolyTune today to keep your streak going!",
  };
}

/**
 * Pure smart reminder planner:
 * - Never fires if disabled or if the user has 0 flashcards & 0 streak.
 * - Never nags later today if the user already studied today and has 0 due cards
 *   by today's reminder slot; rolls cleanly forward to tomorrow instead.
 * - Fires ONLY when flashcards will be due by the scheduled time OR an active
 *   streak needs protecting.
 */
export function computeNextStudyReminder(params: {
  prefs: StudyReminderPrefs;
  vocab: readonly VocabItem[];
  stats: LearningStats;
  now?: Date;
}): ScheduledStudyReminderPlan | null {
  const { prefs, vocab, stats } = params;
  if (!prefs.enabled) return null;

  const activeVocab = vocab.filter((v) => !v.manuallyKnown);
  if (activeVocab.length === 0 && stats.currentStreak <= 0) {
    return null;
  }

  const now = params.now ?? new Date();
  const todayLocalStr = getLocalDateString(now);
  const studiedToday = stats.lastStudyDate === todayLocalStr;

  const todayCandidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    prefs.hour,
    prefs.minute,
    0,
    0,
  );

  // Check if today's reminder slot is still at least 60s ahead.
  if (todayCandidate.getTime() > now.getTime() + 60_000) {
    const dueToday = countDueCardsBy(activeVocab, todayCandidate.getTime());
    const streakAtRiskToday = stats.currentStreak > 0 && !studiedToday;
    if (dueToday > 0 || streakAtRiskToday) {
      const copy = buildReminderCopy(dueToday, stats.currentStreak);
      return {
        fireDate: todayCandidate,
        title: copy.title,
        body: copy.body,
        dueAtFireTime: dueToday,
        isTomorrow: false,
      };
    }
  }

  // Otherwise evaluate tomorrow's slot at the user's preferred time.
  const tomorrowCandidate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + 1,
    prefs.hour,
    prefs.minute,
    0,
    0,
  );
  const dueTomorrow = countDueCardsBy(activeVocab, tomorrowCandidate.getTime());
  const effectiveTomorrowStreak = studiedToday
    ? Math.max(1, stats.currentStreak)
    : stats.currentStreak;

  if (dueTomorrow > 0 || effectiveTomorrowStreak > 0) {
    const copy = buildReminderCopy(dueTomorrow, effectiveTomorrowStreak);
    return {
      fireDate: tomorrowCandidate,
      title: copy.title,
      body: copy.body,
      dueAtFireTime: dueTomorrow,
      isTomorrow: true,
    };
  }

  return null;
}
