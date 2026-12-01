import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentPlaybackPosition } from "../modules/expo-ambient-listener";

const TICK_MS = 100;
const SEEK_GUARD_MS = 900;
const SEEK_CONFIRM_TOLERANCE_MS = 2_500;

export function usePlaybackPosition(
  isPlaying: boolean,
  trackKey: string | null,
  osPositionMs: number,
) {
  const [positionMs, setPositionMs] = useState(0);
  const osPositionRef = useRef(osPositionMs);
  const lastOsSyncRef = useRef(Date.now());
  const seekGuardUntilRef = useRef(0);
  const seekTargetRef = useRef(0);

  useEffect(() => {
    setPositionMs(0);
    osPositionRef.current = 0;
    lastOsSyncRef.current = Date.now();
    seekGuardUntilRef.current = 0;
    seekTargetRef.current = 0;
  }, [trackKey]);

  useEffect(() => {
    const now = Date.now();
    if (now < seekGuardUntilRef.current) {
      if (Math.abs(osPositionMs - seekTargetRef.current) <= SEEK_CONFIRM_TOLERANCE_MS) {
        seekGuardUntilRef.current = 0;
      } else {
        // Ignore stale pre-seek OS broadcast while player flushes its buffer.
        return;
      }
    }
    osPositionRef.current = osPositionMs;
    lastOsSyncRef.current = now;
    setPositionMs(osPositionMs);
  }, [osPositionMs]);

  useEffect(() => {
    if (!isPlaying || trackKey == null) return;

    const intervalId = setInterval(() => {
      const elapsed = Date.now() - lastOsSyncRef.current;
      setPositionMs(osPositionRef.current + elapsed);
    }, TICK_MS);

    return () => clearInterval(intervalId);
  }, [isPlaying, trackKey]);

  const seekOptimistic = useCallback((targetMs: number) => {
    const clamped = Math.max(0, Math.round(targetMs));
    const now = Date.now();
    osPositionRef.current = clamped;
    lastOsSyncRef.current = now;
    seekTargetRef.current = clamped;
    seekGuardUntilRef.current = now + SEEK_GUARD_MS;
    setPositionMs(clamped);
  }, []);

  const resync = useCallback(async () => {
    seekGuardUntilRef.current = 0;
    const osMs = await getCurrentPlaybackPosition();
    osPositionRef.current = osMs;
    lastOsSyncRef.current = Date.now();
    setPositionMs(osMs);
    return osMs;
  }, []);

  return { playbackPositionMs: positionMs, seekOptimistic, resync };
}
