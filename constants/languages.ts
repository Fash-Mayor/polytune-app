export type TargetLanguageCode =
  | "en"
  | "es"
  | "fr"
  | "ko"
  | "ja"
  | "zh"
  | "pt"
  | "de"
  | "ar"
  | "hi";

export type TargetLanguageOption = {
  code: TargetLanguageCode;
  shortLabel: string;
  name: string;
  nativeName: string;
  /** Sample translation of "夜に駆ける" used in Settings → Lyrics Layout preview. */
  sample: string;
};

export const DEFAULT_TARGET_LANGUAGE: TargetLanguageCode = "en";

export const SUPPORTED_TARGET_LANGUAGES: readonly TargetLanguageOption[] = [
  {
    code: "en",
    shortLabel: "EN",
    name: "English",
    nativeName: "English",
    sample: "Racing into the night",
  },
  {
    code: "es",
    shortLabel: "ES",
    name: "Spanish",
    nativeName: "Español",
    sample: "Corriendo hacia la noche",
  },
  {
    code: "fr",
    shortLabel: "FR",
    name: "French",
    nativeName: "Français",
    sample: "Courir dans la nuit",
  },
  {
    code: "ko",
    shortLabel: "KO",
    name: "Korean",
    nativeName: "한국어",
    sample: "밤을 달리다",
  },
  {
    code: "ja",
    shortLabel: "JA",
    name: "Japanese",
    nativeName: "日本語",
    sample: "夜に駆ける",
  },
  {
    code: "zh",
    shortLabel: "ZH",
    name: "Chinese (Simplified)",
    nativeName: "简体中文",
    sample: "奔向黑夜",
  },
  {
    code: "pt",
    shortLabel: "PT",
    name: "Portuguese",
    nativeName: "Português",
    sample: "Correndo pela noite",
  },
  {
    code: "de",
    shortLabel: "DE",
    name: "German",
    nativeName: "Deutsch",
    sample: "In die Nacht rennen",
  },
  {
    code: "ar",
    shortLabel: "AR",
    name: "Arabic",
    nativeName: "العربية",
    sample: "أركض نحو الليل",
  },
  {
    code: "hi",
    shortLabel: "HI",
    name: "Hindi",
    nativeName: "हिन्दी",
    sample: "रात में दौड़ते हुए",
  },
] as const;

const LANGUAGE_MAP: Record<TargetLanguageCode, TargetLanguageOption> =
  Object.fromEntries(
    SUPPORTED_TARGET_LANGUAGES.map((lang) => [lang.code, lang]),
  ) as Record<TargetLanguageCode, TargetLanguageOption>;

export function isSupportedTargetLanguage(
  value: unknown,
): value is TargetLanguageCode {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(
      LANGUAGE_MAP,
      value.trim().toLowerCase(),
    )
  );
}

export function sanitizeTargetLanguage(raw: unknown): TargetLanguageCode {
  if (typeof raw !== "string") return DEFAULT_TARGET_LANGUAGE;
  const normalized = raw.trim().toLowerCase();
  return isSupportedTargetLanguage(normalized)
    ? normalized
    : DEFAULT_TARGET_LANGUAGE;
}

export function getTargetLanguageMeta(
  code: TargetLanguageCode,
): TargetLanguageOption {
  return LANGUAGE_MAP[code] ?? LANGUAGE_MAP[DEFAULT_TARGET_LANGUAGE];
}
