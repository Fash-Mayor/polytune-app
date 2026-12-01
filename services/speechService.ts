import { useEffect, useState } from "react";
import * as Speech from "expo-speech";
import * as Haptics from "expo-haptics";
import { pause } from "../modules/expo-ambient-listener";
import { detectSpeechLocale } from "../utils/languageDetect";

export const TTS_NORMAL_RATE = 0.96;
export const TTS_SLOW_RATE = 0.68;

type SpeechListener = (activeId: string | null) => void;

let activeSpeakingId: string | null = null;
let speechRequestSeq = 0;
let cachedVoices: Speech.Voice[] | null = null;
const listeners = new Set<SpeechListener>();

function emitActiveId(nextId: string | null): void {
  if (activeSpeakingId === nextId) return;
  activeSpeakingId = nextId;
  for (const listener of listeners) {
    listener(nextId);
  }
}

async function loadVoicesOnce(): Promise<Speech.Voice[]> {
  if (cachedVoices !== null) return cachedVoices;
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    cachedVoices = Array.isArray(voices) ? voices : [];
  } catch {
    cachedVoices = [];
  }
  return cachedVoices;
}

function pickVoiceIdentifier(
  voices: readonly Speech.Voice[],
  locale: string,
): string | undefined {
  if (voices.length === 0) return undefined;
  const normTarget = locale.replace(/_/g, "-").toLowerCase();
  const langPrefix = normTarget.split("-")[0] ?? normTarget;

  const exact = voices.find(
    (v) => v.language?.replace(/_/g, "-").toLowerCase() === normTarget,
  );
  if (exact?.identifier) return exact.identifier;

  const prefixMatch = voices.find((v) =>
    v.language?.replace(/_/g, "-").toLowerCase().startsWith(`${langPrefix}-`) ||
    v.language?.replace(/_/g, "-").toLowerCase() === langPrefix,
  );
  return prefixMatch?.identifier;
}

export type SpeakRequest = {
  id: string;
  text: string;
  slow?: boolean;
  sourceLanguage?: string | null;
  contextText?: string | null;
  /** Explicitly pauses background music playback before speaking so TTS is clear. */
  pauseMusic?: boolean;
};

export const SpeechService = {
  getActiveId(): string | null {
    return activeSpeakingId;
  },

  subscribe(listener: SpeechListener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  async stop(): Promise<void> {
    speechRequestSeq += 1;
    emitActiveId(null);
    try {
      await Speech.stop();
    } catch {
      // Ignore if speech engine was already idle.
    }
  },

  async speak(req: SpeakRequest): Promise<void> {
    const cleanText = req.text.trim();
    if (!cleanText) return;

    // Tapping the same active Listen button stops playback cleanly.
    if (activeSpeakingId === req.id) {
      await this.stop();
      return;
    }

    const mySeq = ++speechRequestSeq;
    emitActiveId(req.id);

    void Haptics.selectionAsync().catch(() => {});

    if (req.pauseMusic) {
      void pause().catch(() => {});
    }

    try {
      await Speech.stop();
    } catch {
      // Ignore stop errors before starting next utterance.
    }

    // If another speak() or stop() fired while awaiting stop(), abort cleanly.
    if (mySeq !== speechRequestSeq) return;

    const locale = detectSpeechLocale(cleanText, {
      sourceLanguage: req.sourceLanguage,
      contextText: req.contextText,
    });
    const voices = await loadVoicesOnce();
    if (mySeq !== speechRequestSeq) return;

    const voice = pickVoiceIdentifier(voices, locale);

    try {
      Speech.speak(cleanText, {
        language: locale,
        ...(voice ? { voice } : {}),
        rate: req.slow ? TTS_SLOW_RATE : TTS_NORMAL_RATE,
        pitch: 1.0,
        onDone: () => {
          if (mySeq === speechRequestSeq) {
            emitActiveId(null);
          }
        },
        onStopped: () => {
          if (mySeq === speechRequestSeq) {
            emitActiveId(null);
          }
        },
        onError: () => {
          if (mySeq === speechRequestSeq) {
            emitActiveId(null);
          }
        },
      });
    } catch {
      if (mySeq === speechRequestSeq) {
        emitActiveId(null);
      }
    }
  },
};

export function useActiveSpeechId(): string | null {
  const [activeId, setActiveId] = useState<string | null>(
    SpeechService.getActiveId(),
  );

  useEffect(() => {
    setActiveId(SpeechService.getActiveId());
    return SpeechService.subscribe(setActiveId);
  }, []);

  return activeId;
}
