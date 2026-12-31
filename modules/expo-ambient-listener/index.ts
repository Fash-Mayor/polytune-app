import { Platform } from "react-native";
import { EventEmitter, type EventSubscription } from "expo-modules-core";
import type { MediaEvent, SeekResult } from "../../types/media";
import ExpoAmbientListenerModule from "./src/ExpoAmbientListenerModule";

export type { MediaEvent, SeekResult };

const emitter = new EventEmitter<{
  onMediaChanged: (event: MediaEvent) => void;
}>(ExpoAmbientListenerModule);

function normalizeEvent(event: Partial<MediaEvent>): MediaEvent {
  return {
    title: event.title ?? "",
    artist: event.artist ?? "Unknown Artist",
    albumArt: event.albumArt ?? null,
    isPlaying: event.isPlaying ?? false,
    canSeek: event.canSeek ?? true,
    playbackPositionMs: event.playbackPositionMs ?? 0,
  };
}

export function addMediaListener(
  listener: (event: MediaEvent) => void,
): EventSubscription {
  return emitter.addListener("onMediaChanged", (event) =>
    listener(normalizeEvent(event)),
  );
}

export function togglePlayback(): Promise<void> {
  return ExpoAmbientListenerModule.togglePlayback();
}

export function pause(): Promise<void> {
  if (typeof ExpoAmbientListenerModule.pause === "function") {
    return ExpoAmbientListenerModule.pause();
  }
  return ExpoAmbientListenerModule.togglePlayback();
}

export function play(): Promise<void> {
  if (typeof ExpoAmbientListenerModule.play === "function") {
    return ExpoAmbientListenerModule.play();
  }
  return ExpoAmbientListenerModule.togglePlayback();
}

export async function seekTo(positionMs: number): Promise<SeekResult> {
  if (typeof ExpoAmbientListenerModule.seekTo !== "function") {
    return {
      supported: false,
      sought: false,
      reason: "native_rebuild_required",
    };
  }
  const safeMs = Math.max(0, Math.round(positionMs));
  const result = await ExpoAmbientListenerModule.seekTo(safeMs);
  return {
    supported: Boolean(result?.supported),
    sought: Boolean(result?.sought),
    reason: typeof result?.reason === "string" ? result.reason : undefined,
  };
}

export function skipToNext(): Promise<void> {
  return ExpoAmbientListenerModule.skipToNext();
}

export function skipToPrevious(): Promise<void> {
  return ExpoAmbientListenerModule.skipToPrevious();
}

export function getCurrentPlaybackPosition(): Promise<number> {
  return ExpoAmbientListenerModule.getCurrentPlaybackPosition();
}

/** Poll OS media session, re-emit track metadata, and return latest state. */
export function refreshActiveSession(): Promise<MediaEvent> {
  return ExpoAmbientListenerModule.refreshActiveSession().then(normalizeEvent);
}

export function isNotificationAccessEnabled(): Promise<boolean> {
  return ExpoAmbientListenerModule.isNotificationAccessEnabled();
}

export function openNotificationAccessSettings(): Promise<void> {
  return ExpoAmbientListenerModule.openNotificationAccessSettings();
}

export async function canScheduleExactAlarms(): Promise<boolean> {
  if (Platform.OS !== "android") return true;
  if (typeof ExpoAmbientListenerModule.canScheduleExactAlarms !== "function") {
    return false;
  }
  return Boolean(await ExpoAmbientListenerModule.canScheduleExactAlarms());
}

export async function openExactAlarmSettings(): Promise<void> {
  if (Platform.OS !== "android") return;
  if (typeof ExpoAmbientListenerModule.openExactAlarmSettings !== "function") {
    return;
  }
  await ExpoAmbientListenerModule.openExactAlarmSettings();
}
