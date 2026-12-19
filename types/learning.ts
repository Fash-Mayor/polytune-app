import type { TargetLanguageCode } from "../constants/languages";

export type LyricToken = {
  surface: string;
  lemma: string;
  reading: string;
  phonetic: string;
  ipa: string;
  partOfSpeech: string;
  meaning: string;
  isKeyVocab: boolean;
};

export type LyricExample = {
  sentence: string;
  reading: string;
  phonetic: string;
  ipa: string;
  translation: string;
};

export type LyricExplanation = {
  phoneticVersion?: number;
  sourceLanguage?: string;
  linePhonetic: string;
  lineIpa: string;
  naturalTranslation: string;
  literalMeaning: string;
  grammarNote: string;
  tokens: LyricToken[];
  examples: LyricExample[];
};

export type DeepDiveQuota = {
  used: number;
  limit: number;
  isPro: boolean;
};

export type SrsState = "new" | "learning" | "review" | "relearning";

export type SrsRating = "again" | "good" | "easy";

export type WordMasteryStatus = "known" | "learning" | "unseen";

export type LearnerLevel = "beginner" | "intermediate" | "advanced";

export type SongLevelScore = {
  bestScore: number;
  quizTotal: number;
  attempts: number;
};

export type SongLessonRegenQuota = {
  used: number;
  limit: number;
  isTrial?: boolean;
  isPro?: boolean;
};

export type VocabItem = {
  id: string;
  term: string;
  normalizedTerm: string;
  surfaceForm: string;
  reading: string;
  phonetic: string;
  ipa: string;
  partOfSpeech: string;
  meaning: string;
  nuance: string;
  isPhrase: boolean;
  manuallyKnown: boolean;
  targetLanguage: TargetLanguageCode;
  sourceLanguage: string;
  songTitle: string;
  songArtist: string;
  lyricLine: string;
  lyricRomanised: string;
  lyricTranslation: string;
  srsState: SrsState;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  dueAt: string;
  lastReviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SaveVocabInput = {
  term: string;
  surfaceForm?: string;
  reading?: string;
  phonetic?: string;
  ipa?: string;
  partOfSpeech?: string;
  meaning: string;
  nuance?: string;
  isPhrase?: boolean;
  targetLanguage: TargetLanguageCode;
  sourceLanguage?: string;
  songTitle: string;
  songArtist: string;
  lyricLine: string;
  lyricRomanised?: string;
  lyricTranslation?: string;
};

export type KnownWord = {
  id: string;
  term: string;
  normalizedTerm: string;
  targetLanguage: TargetLanguageCode;
  createdAt: string;
};

export type SongDifficulty = "Beginner" | "Intermediate" | "Advanced";

export type SongLessonKeyWord = {
  surface: string;
  lemma: string;
  reading: string;
  phonetic: string;
  ipa: string;
  partOfSpeech: string;
  meaning: string;
  lyricLine: string;
};

export type SongGrammarPattern = {
  pattern: string;
  explanation: string;
  exampleFromSong: string;
  exampleTranslation: string;
};

export type SongQuizQuestion = {
  id: string;
  type: "cloze" | "meaning";
  prompt: string;
  lyricContext: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
  focusTerm: string;
};

export type SongLesson = {
  sourceLanguage?: string;
  learnerLevel?: LearnerLevel;
  revisionId?: string;
  difficulty: SongDifficulty;
  cefrLevel: string;
  summary: string;
  keyWords: SongLessonKeyWord[];
  grammarPatterns: SongGrammarPattern[];
  quiz: SongQuizQuestion[];
};

export type SongLessonQuota = {
  used: number;
  limit: number;
  isPro: boolean;
  period?: "day" | "week";
};

export type UserSongProgress = {
  id: string;
  songKey: string;
  trackTitle: string;
  artistName: string;
  targetLanguage: TargetLanguageCode;
  learnerLevel: LearnerLevel;
  sourceLanguage: string;
  difficultyLabel: string;
  cefrLevel: string;
  keyWordTerms: string[];
  bestQuizScore: number;
  quizTotal: number;
  quizAttempts: number;
  levelScores: Partial<Record<LearnerLevel, SongLevelScore>>;
  lastStudiedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type SongMasteryBreakdown = {
  knownCount: number;
  learningCount: number;
  totalKeyWords: number;
  masteryPercent: number;
};

export type LearningStats = {
  currentStreak: number;
  longestStreak: number;
  lastStudyDate: string | null;
  totalReviews: number;
  todayReviews: number;
  todayDate: string | null;
  learnerLevel: LearnerLevel;
  levelQuizPasses: number;
  levelPassedKeys: string[];
  updatedAt: string;
};

export type StudyMode = "learn" | "blur" | "cloze" | "immersion";

export type PronunciationWordStatus = "good" | "close" | "missed";

export type PronunciationWordFeedback = {
  text: string;
  status: PronunciationWordStatus;
  note: string;
};

export type PronunciationScoreResult = {
  overallScore: number;
  heardSpeech: boolean;
  verdict: string;
  words: PronunciationWordFeedback[];
  tips: string[];
};

export type PronunciationQuota = {
  used: number;
  limit: number;
  isPro: boolean;
  isTrial?: boolean;
};

export type RecapTimeframe = "month" | "all";

export type RecapThemeId =
  | "signature"
  | "midnight_gold"
  | "sunset_neon"
  | "emerald_studio";

export type RecapTopTrack = {
  trackTitle: string;
  artistName: string;
  masteryPercent: number;
  cefrLevel: string;
  bestQuizScore: number;
  quizTotal: number;
};

export type LearningRecapSummary = {
  timeframe: RecapTimeframe;
  periodLabel: string;
  wordsLearned: number;
  knownWordsCount: number;
  songsStudied: number;
  quizzesCompleted: number;
  totalReviews: number;
  currentStreak: number;
  longestStreak: number;
  topTrack: RecapTopTrack | null;
  topLanguage: TargetLanguageCode | null;
};

export type StudyReminderPrefs = {
  enabled: boolean;
  hour: number;
  minute: number;
  promptDismissed: boolean;
};
