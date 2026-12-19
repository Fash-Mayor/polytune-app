import type { LearnerLevel, SongQuizQuestion } from "../types/learning";
import { shuffleQuizOptions } from "./songMastery";

export const LEARNER_LEVELS: readonly LearnerLevel[] = [
  "beginner",
  "intermediate",
  "advanced",
];

export const DEFAULT_LEARNER_LEVEL: LearnerLevel = "beginner";
export const LEVEL_UP_QUIZ_PASS_TARGET = 30;
export const QUIZ_PASS_THRESHOLD_PERCENT = 80;
export const QUIZ_DRAW_SIZE = 5;

export type LearnerLevelMeta = {
  id: LearnerLevel;
  label: string;
  cefrRange: string;
  description: string;
  nextLevel: LearnerLevel | null;
  nextUnlockSummary: string | null;
};

export const LEARNER_LEVEL_META: Record<LearnerLevel, LearnerLevelMeta> = {
  beginner: {
    id: "beginner",
    label: "Beginner",
    cefrRange: "A1–A2",
    description:
      "Plain-language grammar notes, core everyday words, and foundational quizzes.",
    nextLevel: "intermediate",
    nextUnlockSummary: "Intermediate grammar & nuance breakdowns",
  },
  intermediate: {
    id: "intermediate",
    label: "Intermediate",
    cefrRange: "B1–B2",
    description:
      "Conjugations, colloquial phrasing, mid-frequency vocab, and context-driven quizzes.",
    nextLevel: "advanced",
    nextUnlockSummary: "Advanced idiom, slang & cultural nuance breakdowns",
  },
  advanced: {
    id: "advanced",
    label: "Advanced",
    cefrRange: "C1–C2",
    description:
      "Poetic imagery, slang, idioms, cultural register, and nuanced near-synonym quizzes.",
    nextLevel: null,
    nextUnlockSummary: null,
  },
};

export function sanitizeLearnerLevel(value: unknown): LearnerLevel {
  if (typeof value !== "string") return DEFAULT_LEARNER_LEVEL;
  const norm = value.trim().toLowerCase();
  if (norm === "beginner" || norm === "intermediate" || norm === "advanced") {
    return norm;
  }
  return DEFAULT_LEARNER_LEVEL;
}

const LANGUAGE_NAME_TO_CODE: Record<string, string> = {
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
  mandarin: "zh",
  "mandarin chinese": "zh",
  cantonese: "zh",
  spanish: "es",
  french: "fr",
  portuguese: "pt",
  german: "de",
  arabic: "ar",
  hindi: "hi",
  english: "en",
  italian: "it",
  russian: "ru",
  thai: "th",
  turkish: "tr",
  vietnamese: "vi",
  indonesian: "id",
  yoruba: "yo",
  igbo: "ig",
  hausa: "ha",
  swahili: "sw",
  tagalog: "tl",
  filipino: "tl",
  dutch: "nl",
  polish: "pl",
  ukrainian: "uk",
  greek: "el",
  hebrew: "he",
  persian: "fa",
  farsi: "fa",
  urdu: "ur",
  bengali: "bn",
  tamil: "ta",
  telugu: "te",
  punjabi: "pa",
  swedish: "sv",
  norwegian: "no",
  danish: "da",
  finnish: "fi",
};

const SOURCE_LANGUAGE_LABELS: Record<string, { name: string; shortLabel: string }> = {
  ja: { name: "Japanese", shortLabel: "JA" },
  ko: { name: "Korean", shortLabel: "KO" },
  zh: { name: "Chinese", shortLabel: "ZH" },
  es: { name: "Spanish", shortLabel: "ES" },
  fr: { name: "French", shortLabel: "FR" },
  pt: { name: "Portuguese", shortLabel: "PT" },
  de: { name: "German", shortLabel: "DE" },
  ar: { name: "Arabic", shortLabel: "AR" },
  hi: { name: "Hindi", shortLabel: "HI" },
  en: { name: "English", shortLabel: "EN" },
  it: { name: "Italian", shortLabel: "IT" },
  ru: { name: "Russian", shortLabel: "RU" },
  th: { name: "Thai", shortLabel: "TH" },
  tr: { name: "Turkish", shortLabel: "TR" },
  vi: { name: "Vietnamese", shortLabel: "VI" },
  id: { name: "Indonesian", shortLabel: "ID" },
  yo: { name: "Yoruba", shortLabel: "YO" },
  ig: { name: "Igbo", shortLabel: "IG" },
  ha: { name: "Hausa", shortLabel: "HA" },
  sw: { name: "Swahili", shortLabel: "SW" },
  tl: { name: "Tagalog", shortLabel: "TL" },
  nl: { name: "Dutch", shortLabel: "NL" },
  pl: { name: "Polish", shortLabel: "PL" },
  uk: { name: "Ukrainian", shortLabel: "UK" },
  el: { name: "Greek", shortLabel: "EL" },
  he: { name: "Hebrew", shortLabel: "HE" },
  fa: { name: "Persian", shortLabel: "FA" },
  ur: { name: "Urdu", shortLabel: "UR" },
  bn: { name: "Bengali", shortLabel: "BN" },
  ta: { name: "Tamil", shortLabel: "TA" },
  te: { name: "Telugu", shortLabel: "TE" },
  pa: { name: "Punjabi", shortLabel: "PA" },
  sv: { name: "Swedish", shortLabel: "SV" },
  no: { name: "Norwegian", shortLabel: "NO" },
  da: { name: "Danish", shortLabel: "DA" },
  fi: { name: "Finnish", shortLabel: "FI" },
};

/**
 * Normalizes a BCP-47 locale tag or language name (e.g. "ja-JP", "Japanese")
 * to its primary lowercase ISO code (e.g. "ja"). Returns "" if blank/unknown.
 */
export function normalizeSourceLanguageCode(
  raw: string | null | undefined,
): string {
  if (!raw || typeof raw !== "string") return "";
  const clean = raw.trim().toLowerCase();
  if (!clean || clean === "unknown" || clean === "und") return "";

  if (LANGUAGE_NAME_TO_CODE[clean]) {
    return LANGUAGE_NAME_TO_CODE[clean]!;
  }

  const primary = clean.split(/[-_\s]/)[0] ?? "";
  if (LANGUAGE_NAME_TO_CODE[primary]) {
    return LANGUAGE_NAME_TO_CODE[primary]!;
  }
  if (/^[a-z]{2,3}$/.test(primary)) {
    return primary;
  }
  return "";
}

/**
 * Script-based fallback for older saved vocabulary cards that predate
 * `sourceLanguage` persistence.
 */
export function inferSourceLanguageFromText(text: string): string {
  const sample = text?.trim() ?? "";
  if (!sample) return "";
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(sample)) return "ko";
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(sample)) return "ja";
  if (/[\u4E00-\u9FFF]/.test(sample)) return "zh";
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(sample)) return "ar";
  if (/[\u0900-\u097F]/.test(sample)) return "hi";
  if (/[\u0400-\u04FF]/.test(sample)) return "ru";
  if (/[\u0E00-\u0E7F]/.test(sample)) return "th";
  if (/[\u0590-\u05FF]/.test(sample)) return "he";
  if (/[\u0370-\u03FF]/.test(sample)) return "el";
  return "";
}

export function resolveVocabSourceLanguage(item: {
  sourceLanguage?: string;
  term: string;
  lyricLine: string;
}): string {
  const normalized = normalizeSourceLanguageCode(item.sourceLanguage);
  if (normalized) return normalized;
  return inferSourceLanguageFromText(`${item.term} ${item.lyricLine}`);
}

export function getSourceLanguageDisplay(code: string): {
  code: string;
  name: string;
  shortLabel: string;
} {
  const norm = normalizeSourceLanguageCode(code);
  if (!norm) {
    return { code: "other", name: "Other", shortLabel: "OTHER" };
  }
  const known = SOURCE_LANGUAGE_LABELS[norm];
  if (known) {
    return { code: norm, ...known };
  }
  const upper = norm.toUpperCase();
  return { code: norm, name: upper, shortLabel: upper };
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

/**
 * Draws up to `count` questions from a cached 5–10 question bank, prioritizing
 * unseen questions first, then previously missed questions, then remaining ones,
 * and shuffles each question's 4 answer choices.
 */
export function sampleQuizQuestions(
  bank: readonly SongQuizQuestion[],
  options?: {
    count?: number;
    previouslySeenIds?: ReadonlySet<string>;
    previouslyMissedIds?: ReadonlySet<string>;
  },
): SongQuizQuestion[] {
  if (bank.length === 0) return [];
  const count = Math.max(1, options?.count ?? QUIZ_DRAW_SIZE);
  const seen = options?.previouslySeenIds;
  const missed = options?.previouslyMissedIds;

  const unseen: SongQuizQuestion[] = [];
  const seenMissed: SongQuizQuestion[] = [];
  const seenCorrect: SongQuizQuestion[] = [];

  for (const q of bank) {
    if (!seen || !seen.has(q.id)) {
      unseen.push(q);
    } else if (missed?.has(q.id)) {
      seenMissed.push(q);
    } else {
      seenCorrect.push(q);
    }
  }

  shuffleInPlace(unseen);
  shuffleInPlace(seenMissed);
  shuffleInPlace(seenCorrect);

  const picked = [...unseen, ...seenMissed, ...seenCorrect].slice(0, count);
  return picked.map((q) => shuffleQuizOptions(q));
}
