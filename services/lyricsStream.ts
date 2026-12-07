import EventSource from "react-native-sse";
import type { TargetLanguageCode } from "../constants/languages";
import type { LyricLine } from "../types/lyrics";

const SUPABASE_URL = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").replace(
  /\/+$/,
  "",
);
const SUPABASE_FUNCTION_URL =
  process.env.EXPO_PUBLIC_SUPABASE_FUNCTION_URL ||
  (SUPABASE_URL ? `${SUPABASE_URL}/functions/v1/fetch-lyrics` : "");
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? "";

export type StreamQuota = { used: number; limit: number; isPro: boolean };

export type LyricsStreamCallbacks = {
  onLine: (line: LyricLine) => void;
  onLines?: (lines: LyricLine[]) => void;
  onMeta: (meta: {
    synced: boolean;
    targetLanguage?: string;
    quota?: StreamQuota;
  }) => void;
  onDone: () => void;
  onError: (message: string, code?: string, retryAfterSec?: number) => void;
};

// `accessToken` is the signed-in user's Supabase session access token (see
// hooks/useLyricsStream.ts), not the shared anon key - the edge function
// uses it to identify the caller and enforce the free-trial quota (Step 5).
// The `apikey` header stays the anon key regardless; that one's just for
// Supabase's gateway routing, unrelated to who the user is.
export function startLyricsStream(
  title: string,
  artist: string,
  accessToken: string,
  targetLanguage: TargetLanguageCode,
  callbacks: LyricsStreamCallbacks,
): EventSource {
  const es = new EventSource(SUPABASE_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${accessToken}`,
      "x-polytune-batch-sse": "1",
    },
    body: JSON.stringify({
      trackTitle: title,
      artistName: artist,
      targetLanguage,
    }),
  });

  es.addEventListener("message", (event: any) => {
    // Use a type guard to ensure data exists and is a string
    const dataString = event?.data;

    if (typeof dataString !== "string") {
      console.warn("Received non-string data or null from SSE");
      return;
    }

    try {
      const data = JSON.parse(event.data);

      if (data.error) {
        es.close();
        const retryAfterSec =
          typeof data.retryAfterSec === "number" &&
          Number.isFinite(data.retryAfterSec)
            ? data.retryAfterSec
            : undefined;
        callbacks.onError(data.error, data.code, retryAfterSec);
        return;
      }

      if (Array.isArray(data.items)) {
        const validItems = data.items.filter(
          (item: unknown): item is LyricLine =>
            item !== null && typeof item === "object",
        );
        if (validItems.length > 0) {
          if (callbacks.onLines) {
            callbacks.onLines(validItems);
          } else {
            for (const item of validItems) {
              callbacks.onLine(item);
            }
          }
        }
      } else if (data.item) {
        callbacks.onLine(data.item);
      }

      if (data.meta) {
        callbacks.onMeta(data.meta);
      }

      if (data.done) {
        es.close();
        callbacks.onDone();
      }
    } catch (error) {
      console.error("SSE parse error:", error);
    }
  });

  es.addEventListener("error", () => {
    es.close();
    callbacks.onError("Stream connection failed");
  });

  return es;
}
