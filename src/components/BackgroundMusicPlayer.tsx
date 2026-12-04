import { useEffect, useRef } from 'react';
import {
  MAX_BACKGROUND_MUSIC_VOLUME,
  clampBackgroundMusicVolume,
  getNextTrackIndex,
} from '../lib/museumLogic';
import type { MusicTrack } from '../lib/museumTypes';

interface BackgroundMusicPlayerProps {
  tracks: MusicTrack[];
  unlocked: boolean;
  mutedByUser: boolean;
  silencedByRoom: boolean; // True when inside Black Room or watching an exhibit video
  currentTrackIndex: number;
  onTrackChange: (nextIndex: number) => void;
}

export function BackgroundMusicPlayer({
  tracks,
  unlocked,
  mutedByUser,
  silencedByRoom,
  currentTrackIndex,
  onTrackChange,
}: BackgroundMusicPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentTrack =
    currentTrackIndex >= 0 && currentTrackIndex < tracks.length
      ? tracks[currentTrackIndex]
      : tracks[0] || null;

  const shouldPlay =
    unlocked && !mutedByUser && !silencedByRoom && Boolean(currentTrack);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!currentTrack) {
      audio.pause();
      audio.removeAttribute('src');
      return;
    }

    if (audio.dataset.trackId !== currentTrack.id) {
      audio.dataset.trackId = currentTrack.id;
      audio.src = currentTrack.audioUrl;
      audio.load();
    }

    audio.loop = tracks.length === 1;
    audio.volume = clampBackgroundMusicVolume(MAX_BACKGROUND_MUSIC_VOLUME);

    if (shouldPlay) {
      audio.play().catch(() => {
        // Autoplay blocked until next gesture
      });
    } else {
      audio.pause();
    }
  }, [currentTrack, shouldPlay, tracks.length]);

  return (
    <audio
      ref={audioRef}
      playsInline
      preload="auto"
      onPlay={(e) => {
        e.currentTarget.volume = clampBackgroundMusicVolume(MAX_BACKGROUND_MUSIC_VOLUME);
      }}
      onVolumeChange={(e) => {
        if (e.currentTarget.volume > MAX_BACKGROUND_MUSIC_VOLUME) {
          e.currentTarget.volume = MAX_BACKGROUND_MUSIC_VOLUME;
        }
      }}
      onEnded={() => {
        if (tracks.length > 1) {
          onTrackChange(getNextTrackIndex(currentTrackIndex, tracks.length));
        } else if (tracks.length === 1 && audioRef.current && shouldPlay) {
          audioRef.current.currentTime = 0;
          audioRef.current.volume = clampBackgroundMusicVolume(MAX_BACKGROUND_MUSIC_VOLUME);
          audioRef.current.play().catch(() => {});
        }
      }}
    />
  );
}
