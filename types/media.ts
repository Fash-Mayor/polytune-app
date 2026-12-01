export type MediaEvent = {
  title: string;
  artist: string;
  albumArt: string | null;
  isPlaying: boolean;
  canSeek?: boolean;
  playbackPositionMs: number;
};

export type SeekResult = {
  supported: boolean;
  sought: boolean;
  reason?: string;
};

export type CurrentTrack = {
  title: string;
  artist: string;
  albumArt: string | null;
};
