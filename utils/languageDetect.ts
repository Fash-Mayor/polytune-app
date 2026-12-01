const SHORT_CODE_TO_LOCALE: Record<string, string> = {
  en: "en-US",
  es: "es-ES",
  fr: "fr-FR",
  ko: "ko-KR",
  ja: "ja-JP",
  zh: "zh-CN",
  pt: "pt-BR",
  de: "de-DE",
  ar: "ar-SA",
  hi: "hi-IN",
  it: "it-IT",
  ru: "ru-RU",
  th: "th-TH",
  tr: "tr-TR",
  vi: "vi-VN",
  id: "id-ID",
  nl: "nl-NL",
  pl: "pl-PL",
  sv: "sv-SE",
  el: "el-GR",
  he: "he-IL",
  ta: "ta-IN",
  uk: "uk-UA",
};

/**
 * Normalizes a BCP-47 language tag or 2-letter ISO code into a clean TTS locale.
 */
export function normalizeSpeechLocale(raw?: string | null): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/_/g, "-");
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (SHORT_CODE_TO_LOCALE[lower]) {
    return SHORT_CODE_TO_LOCALE[lower]!;
  }

  const parts = cleaned.split("-").filter(Boolean);
  if (parts.length >= 2 && /^[a-z]{2,3}$/i.test(parts[0]!) && /^[a-z0-9]{2,4}$/i.test(parts[1]!)) {
    return `${parts[0]!.toLowerCase()}-${parts[1]!.toUpperCase()}`;
  }

  return null;
}

/**
 * Instant Unicode script detection for non-Latin languages.
 */
export function detectScriptLocale(sample?: string | null): string | null {
  if (!sample) return null;
  // Japanese Kana (Hiragana or Katakana) takes precedence over shared CJK Hanzi.
  if (/[\u3040-\u309f\u30a0-\u30ff]/.test(sample)) return "ja-JP";
  if (/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/.test(sample)) return "ko-KR";
  if (/[\u4e00-\u9fff]/.test(sample)) return "zh-CN";
  if (/[\u0600-\u06ff]/.test(sample)) return "ar-SA";
  if (/[\u0900-\u097f]/.test(sample)) return "hi-IN";
  if (/[\u0400-\u04ff]/.test(sample)) return "ru-RU";
  if (/[\u0e00-\u0e7f]/.test(sample)) return "th-TH";
  if (/[\u0370-\u03ff]/.test(sample)) return "el-GR";
  if (/[\u0590-\u05ff]/.test(sample)) return "he-IL";
  if (/[\u0b80-\u0bff]/.test(sample)) return "ta-IN";
  return null;
}

type LatinProfile = {
  locale: string;
  exclusiveChars?: RegExp;
  diacritics?: RegExp;
  stopwords: readonly string[];
};

const LATIN_PROFILES: readonly LatinProfile[] = [
  {
    locale: "es-ES",
    exclusiveChars: /[¿¡ñÑ]/,
    diacritics: /[áéíóúüÁÉÍÓÚÜ]/g,
    stopwords: [
      "el", "la", "los", "las", "que", "por", "para", "con", "una", "uno",
      "estoy", "tengo", "quiero", "corazon", "corazón", "noche", "amor", "vida",
      "sin", "pero", "como", "cuando", "donde", "eres", "soy", "siempre", "nunca",
      "bajo", "verano", "todo", "nada", "contigo", "mi", "mis", "tu", "tus",
    ],
  },
  {
    locale: "fr-FR",
    exclusiveChars: /[œŒ]/,
    diacritics: /[àâçéèêëîïôùûüÿÀÂÇÉÈÊËÎÏÔÙÛÜŸ]/g,
    stopwords: [
      "je", "tu", "il", "elle", "nous", "vous", "ils", "elles", "le", "les",
      "des", "du", "une", "dans", "avec", "pour", "sur", "pas", "plus", "tout",
      "mon", "ma", "mes", "ton", "ta", "tes", "qui", "quoi", "mais", "sans",
      "suis", "est", "sont", "c'est", "j'ai", "qu'on", "cœur", "coeur", "nuit",
    ],
  },
  {
    locale: "pt-BR",
    exclusiveChars: /[ãõÃÕ]/,
    diacritics: /[áàâãçéêíóôõúÁÀÂÃÇÉÊÍÓÔÕÚ]/g,
    stopwords: [
      "não", "nao", "você", "voce", "com", "para", "meu", "minha", "seu", "sua",
      "isso", "aqui", "agora", "então", "entao", "coração", "coracao", "saudade",
      "noite", "tudo", "mais", "como", "quando", "porque", "estou", "quero", "sem",
    ],
  },
  {
    locale: "de-DE",
    exclusiveChars: /[ß]/,
    diacritics: /[äöüÄÖÜ]/g,
    stopwords: [
      "ich", "du", "wir", "ihr", "sie", "und", "nicht", "dich", "mich", "mein",
      "dein", "ein", "eine", "der", "die", "das", "den", "dem", "mit", "für",
      "auf", "ist", "bin", "bist", "sind", "aber", "wenn", "noch", "nur", "herz",
    ],
  },
  {
    locale: "it-IT",
    diacritics: /[àèéìíîòóùúÀÈÉÌÍÎÒÓÙÚ]/g,
    stopwords: [
      "che", "non", "sono", "sei", "perché", "perche", "con", "per", "una",
      "gli", "della", "delle", "nel", "nella", "amore", "cuore", "notte",
      "sempre", "senza", "quando", "dove", "come", "tutto", "ancora", "voglio",
    ],
  },
  {
    locale: "en-US",
    stopwords: [
      "the", "and", "you", "that", "this", "with", "for", "are", "was", "were",
      "have", "from", "they", "your", "what", "when", "where", "just", "know",
      "like", "love", "night", "heart", "never", "always", "into", "through",
    ],
  },
];

function detectLatinLocale(sample: string): string | null {
  const trimmed = sample.trim();
  if (!trimmed) return null;

  for (const profile of LATIN_PROFILES) {
    if (profile.exclusiveChars && profile.exclusiveChars.test(trimmed)) {
      return profile.locale;
    }
  }

  const tokens = trimmed
    .toLowerCase()
    .split(/[^a-zà-öø-ÿœ']+/)
    .filter(Boolean);

  let bestLocale: string | null = null;
  let bestScore = 0;

  for (const profile of LATIN_PROFILES) {
    let score = 0;
    const stopSet = new Set(profile.stopwords);
    for (const tok of tokens) {
      if (stopSet.has(tok)) {
        score += 2;
      }
    }
    if (profile.diacritics) {
      const matches = trimmed.match(profile.diacritics);
      if (matches && matches.length > 0) {
        score += Math.min(3, matches.length);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestLocale = profile.locale;
    }
  }

  return bestScore >= 2 ? bestLocale : null;
}

/**
 * Resolves the best BCP-47 speech locale for a lyric word, phrase, or sentence.
 * Uses explicit `sourceLanguage` first, then Unicode script detection, then
 * Latin diacritic/stopword scoring across `contextText + text` (so ambiguous
 * single words like "sol" disambiguate cleanly from their full lyric line).
 */
export function detectSpeechLocale(
  text: string,
  options?: {
    sourceLanguage?: string | null;
    contextText?: string | null;
  },
): string {
  const explicit = normalizeSpeechLocale(options?.sourceLanguage);
  if (explicit) return explicit;

  const textScript = detectScriptLocale(text);
  if (textScript) return textScript;

  const contextScript = detectScriptLocale(options?.contextText);
  if (contextScript) return contextScript;

  const combined = options?.contextText
    ? `${options.contextText} ${text}`
    : text;
  const latinLocale = detectLatinLocale(combined);
  if (latinLocale) return latinLocale;

  return "en-US";
}
