import type { SrsRating, SrsState, VocabItem } from "../types/learning";

// Simplified FSRS-4.5 default weights tuned for 3-button rating (Again=1, Good=3, Easy=4).
const W = {
  initSAgain: 0.4,
  initSGood: 2.3,
  initSEasy: 6.0,
  initD0: 5.0,
  dDeltaAgain: 1.2,
  dDeltaGood: -0.15,
  dDeltaEasy: -0.85,
  meanReversion: 0.08,
  // Stability growth factors
  goodGrowthFactor: 1.95,
  easyBonus: 1.35,
  lapseStabilityRatio: 0.3,
  minStability: 0.25,
  maxIntervalDays: 365,
} as const;

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export type SrsCardSnapshot = Pick<
  VocabItem,
  "srsState" | "stability" | "difficulty" | "reps" | "lapses" | "dueAt" | "lastReviewedAt"
>;

export type SrsScheduleResult = SrsCardSnapshot & {
  intervalMs: number;
  intervalLabel: string;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function nextDifficulty(currentD: number, rating: SrsRating): number {
  const delta =
    rating === "again"
      ? W.dDeltaAgain
      : rating === "easy"
        ? W.dDeltaEasy
        : W.dDeltaGood;
  const raw = currentD + delta;
  // Mean reversion gently pulls extreme difficulty values toward D0.
  const reverted = W.meanReversion * W.initD0 + (1 - W.meanReversion) * raw;
  return Number(clamp(reverted, 1, 10).toFixed(3));
}

function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + elapsedDays / (9 * stability), -1);
}

export function formatInterval(intervalMs: number): string {
  const minutes = Math.max(1, Math.round(intervalMs / MS_PER_MINUTE));
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(intervalMs / MS_PER_HOUR);
  if (hours < 24) return `${hours}h`;
  const days = Math.max(1, Math.round(intervalMs / MS_PER_DAY));
  if (days < 30) return `${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return `${months}mo`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, "");
  return `${years}y`;
}

export function scheduleCard(
  card: SrsCardSnapshot,
  rating: SrsRating,
  now: Date = new Date(),
): SrsScheduleResult {
  const nowMs = now.getTime();
  const prevReviewedMs = card.lastReviewedAt
    ? Date.parse(card.lastReviewedAt)
    : NaN;
  const elapsedDays = Number.isFinite(prevReviewedMs)
    ? Math.max(0, (nowMs - prevReviewedMs) / MS_PER_DAY)
    : 0;

  let srsState: SrsState = card.srsState;
  let stability = card.stability;
  let difficulty = card.difficulty || W.initD0;
  let reps = card.reps;
  let lapses = card.lapses;
  let intervalMs: number;

  if (card.srsState === "new" || card.reps === 0) {
    difficulty =
      rating === "again"
        ? clamp(W.initD0 + 1.1, 1, 10)
        : rating === "easy"
          ? clamp(W.initD0 - 1.1, 1, 10)
          : W.initD0;

    if (rating === "again") {
      srsState = "learning";
      stability = W.initSAgain;
      intervalMs = 10 * MS_PER_MINUTE;
      reps = 1;
    } else if (rating === "good") {
      srsState = "review";
      stability = W.initSGood;
      intervalMs = 1 * MS_PER_DAY;
      reps = 1;
    } else {
      srsState = "review";
      stability = W.initSEasy;
      intervalMs = 4 * MS_PER_DAY;
      reps = 1;
    }
  } else {
    difficulty = nextDifficulty(difficulty, rating);

    if (rating === "again") {
      srsState = card.srsState === "review" ? "relearning" : "learning";
      if (card.srsState === "review") {
        lapses += 1;
      }
      stability = Math.max(W.minStability, stability * W.lapseStabilityRatio);
      intervalMs = 10 * MS_PER_MINUTE;
      reps += 1;
    } else {
      const r = retrievability(elapsedDays, Math.max(W.minStability, stability));
      // FSRS-style recall boost: harder memories recalled right near forgetting grow more.
      const difficultyFactor = (11 - difficulty) / 6;
      const recallGain =
        1 +
        W.goodGrowthFactor *
          Math.max(0.4, difficultyFactor) *
          Math.pow(Math.max(0.5, stability), -0.15) *
          (0.65 + (1 - r));

      const baseStability = Math.max(W.minStability, stability);
      const nextS =
        rating === "easy"
          ? baseStability * recallGain * W.easyBonus
          : baseStability * recallGain;

      stability = clamp(Number(nextS.toFixed(3)), 1, W.maxIntervalDays);
      srsState = "review";
      reps += 1;

      const minDays = rating === "easy" ? 3 : 1;
      const intervalDays = clamp(Math.round(stability), minDays, W.maxIntervalDays);
      intervalMs = intervalDays * MS_PER_DAY;
    }
  }

  const dueAt = new Date(nowMs + intervalMs).toISOString();
  return {
    srsState,
    stability: Number(stability.toFixed(3)),
    difficulty: Number(difficulty.toFixed(3)),
    reps,
    lapses,
    dueAt,
    lastReviewedAt: now.toISOString(),
    intervalMs,
    intervalLabel: formatInterval(intervalMs),
  };
}

export function previewIntervals(
  card: SrsCardSnapshot,
  now: Date = new Date(),
): Record<SrsRating, string> {
  return {
    again: scheduleCard(card, "again", now).intervalLabel,
    good: scheduleCard(card, "good", now).intervalLabel,
    easy: scheduleCard(card, "easy", now).intervalLabel,
  };
}

export const FSRS_MASTERY_MIN_REPS = 3;
export const FSRS_MASTERY_MIN_STABILITY_DAYS = 14;

export function isCardFsrsMastered(
  card: Pick<VocabItem, "reps" | "stability">,
): boolean {
  return (
    card.reps >= FSRS_MASTERY_MIN_REPS &&
    card.stability >= FSRS_MASTERY_MIN_STABILITY_DAYS
  );
}

export function isCardDue(
  card: Pick<VocabItem, "dueAt"> & { manuallyKnown?: boolean },
  now: Date = new Date(),
): boolean {
  if (card.manuallyKnown) return false;
  const dueMs = Date.parse(card.dueAt);
  if (!Number.isFinite(dueMs)) return true;
  return dueMs <= now.getTime();
}

export function sortDueCards(
  cards: VocabItem[],
  now: Date = new Date(),
): VocabItem[] {
  return cards
    .filter((card) => isCardDue(card, now))
    .sort((a, b) => {
      // Learning/relearning cards first, then oldest due review cards, then new cards.
      const rank = (s: SrsState) =>
        s === "relearning" ? 0 : s === "learning" ? 1 : s === "review" ? 2 : 3;
      const rDiff = rank(a.srsState) - rank(b.srsState);
      if (rDiff !== 0) return rDiff;
      return Date.parse(a.dueAt) - Date.parse(b.dueAt);
    });
}
