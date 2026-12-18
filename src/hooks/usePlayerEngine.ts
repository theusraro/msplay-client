import { useState, useEffect, useRef, useCallback } from 'react';
import { PlayerEngineCore } from '@/services/PlayerEngineCore';
import {
  PlaybackState,
  PlayerError,
  StreamSource,
  AudioTrack,
  SubtitleTrack,
  VideoQuality,
  PlayerStats,
  PlayerBufferProfile,
} from '@/types/player';
import { useProfileStore } from '@/store/profileStore';
import { syncWatchProgress } from '@/services/playbackManager';

export interface UsePlayerEngineReturn {
  // Estados Reativos
  playbackState: PlaybackState;
  error: PlayerError | null;
  stats: PlayerStats;
  audioTracks: AudioTrack[];
  subtitleTracks: SubtitleTrack[];
  videoQualities: VideoQuality[];
  currentSource: StreamSource | null;

  // Ref Callback para o elemento <video>
  videoRef: (element: HTMLVideoElement | null) => void;

  // Ações de Reprodução
  loadStream: (source: StreamSource, bufferOverride?: Partial<PlayerBufferProfile>) => Promise<boolean>;
  play: () => void;
  pause: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setAudioTrack: (id: number) => void;
  setSubtitleTrack: (id: number) => void;
  setVideoQuality: (id: number) => void;
  stop: () => void;
}

export function usePlayerEngine(): UsePlayerEngineReturn {
  const { activeProfile } = useProfileStore();

  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [error, setError] = useState<PlayerError | null>(null);
  const [stats, setStats] = useState<PlayerStats>({
    currentTime: 0,
    duration: 0,
    bufferedSeconds: 0,
  });
  const [audioTracks, setAudioTracks] = useState<AudioTrack[]>([]);
  const [subtitleTracks, setSubtitleTracks] = useState<SubtitleTrack[]>([]);
  const [videoQualities, setVideoQualities] = useState<VideoQuality[]>([]);
  const [currentSource, setCurrentSource] = useState<StreamSource | null>(null);

  // Instância singleton do motor gerenciada no ciclo de vida do componente
  const engineRef = useRef<PlayerEngineCore | null>(null);
  const videoElementRef = useRef<HTMLVideoElement | null>(null);
  const progressSyncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  if (!engineRef.current) {
    engineRef.current = new PlayerEngineCore();
  }

  // Ref callback para anexar/desanexar elemento de vídeo dinamicamente
  const videoRef = useCallback((element: HTMLVideoElement | null) => {
    videoElementRef.current = element;
    if (engineRef.current) {
      if (element) {
        engineRef.current.attachVideoElement(element);
      } else {
        engineRef.current.detachVideoElement();
      }
    }
  }, []);

  // Subscrições aos eventos do motor
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    const unsubState = engine.onStateChange(setPlaybackState);
    const unsubError = engine.onError(setError);
    const unsubStats = engine.onStats(setStats);
    const unsubTracks = engine.onTracks((audios, subs, qualities) => {
      setAudioTracks(audios);
      setSubtitleTracks(subs);
      setVideoQualities(qualities);
    });

    return () => {
      unsubState();
      unsubError();
      unsubStats();
      unsubTracks();
    };
  }, []);

  // Rotina de persistência periódica de progresso para VOD (filmes e episódios)
  useEffect(() => {
    if (progressSyncTimerRef.current) {
      clearInterval(progressSyncTimerRef.current);
      progressSyncTimerRef.current = null;
    }

    const isVod = currentSource?.type === 'movie' || currentSource?.type === 'series';
    const isPlaying = playbackState === 'playing';

    if (isVod && isPlaying && activeProfile && currentSource) {
      progressSyncTimerRef.current = setInterval(() => {
        if (stats.currentTime > 0) {
          syncWatchProgress({
            profileId: activeProfile.id,
            contentType: currentSource.type,
            streamId: currentSource.streamId,
            title: currentSource.title,
            posterUrl: currentSource.posterUrl,
            durationSeconds: Math.round(stats.duration),
            progressSeconds: Math.round(stats.currentTime),
            seriesId: currentSource.seriesId,
            seasonNumber: currentSource.seasonNumber,
            episodeNumber: currentSource.episodeNumber,
            categoryId: currentSource.categoryId,
            isSeek: false,
          }).catch(() => {
            // Falhas transitórias no sync não interrompem a reprodução
          });
        }
      }, 10000); // Sync a cada 10 segundos
    }

    return () => {
      if (progressSyncTimerRef.current) {
        clearInterval(progressSyncTimerRef.current);
        progressSyncTimerRef.current = null;
      }
    };
  }, [playbackState, currentSource, activeProfile, stats.currentTime, stats.duration]);

  // Ação de carregamento
  const loadStream = useCallback(
    async (source: StreamSource, bufferOverride?: Partial<PlayerBufferProfile>): Promise<boolean> => {
      if (!activeProfile) {
        setError({
          code: 'NO_ACTIVE_PROFILE',
          category: 'parental',
          message: 'Nenhum perfil ativo selecionado para reprodução.',
          isRecoverable: false,
        });
        return false;
      }

      setCurrentSource(source);
      if (engineRef.current) {
        return await engineRef.current.loadSource(source, activeProfile, bufferOverride);
      }
      return false;
    },
    [activeProfile]
  );

  const play = useCallback(() => {
    engineRef.current?.play();
  }, []);

  const pause = useCallback(() => {
    engineRef.current?.pause();

    // Sincroniza progresso imediatamente ao pausar VOD
    if (
      (currentSource?.type === 'movie' || currentSource?.type === 'series') &&
      activeProfile &&
      currentSource &&
      stats.currentTime > 0
    ) {
      syncWatchProgress({
        profileId: activeProfile.id,
        contentType: currentSource.type,
        streamId: currentSource.streamId,
        title: currentSource.title,
        posterUrl: currentSource.posterUrl,
        durationSeconds: Math.round(stats.duration),
        progressSeconds: Math.round(stats.currentTime),
        seriesId: currentSource.seriesId,
        seasonNumber: currentSource.seasonNumber,
        episodeNumber: currentSource.episodeNumber,
        categoryId: currentSource.categoryId,
        isSeek: false,
      }).catch(() => {});
    }
  }, [currentSource, activeProfile, stats.currentTime, stats.duration]);

  const seek = useCallback(
    (seconds: number) => {
      engineRef.current?.seek(seconds);

      // Sincroniza progresso com flag isSeek = true
      if (
        (currentSource?.type === 'movie' || currentSource?.type === 'series') &&
        activeProfile &&
        currentSource
      ) {
        syncWatchProgress({
          profileId: activeProfile.id,
          contentType: currentSource.type,
          streamId: currentSource.streamId,
          title: currentSource.title,
          posterUrl: currentSource.posterUrl,
          durationSeconds: Math.round(stats.duration),
          progressSeconds: Math.round(seconds),
          seriesId: currentSource.seriesId,
          seasonNumber: currentSource.seasonNumber,
          episodeNumber: currentSource.episodeNumber,
          categoryId: currentSource.categoryId,
          isSeek: true,
        }).catch(() => {});
      }
    },
    [currentSource, activeProfile, stats.duration]
  );

  const setVolume = useCallback((vol: number) => {
    engineRef.current?.setVolume(vol);
  }, []);

  const setMuted = useCallback((muted: boolean) => {
    engineRef.current?.setMuted(muted);
  }, []);

  const setAudioTrack = useCallback((id: number) => {
    engineRef.current?.setAudioTrack(id);
  }, []);

  const setSubtitleTrack = useCallback((id: number) => {
    engineRef.current?.setSubtitleTrack(id);
  }, []);

  const setVideoQuality = useCallback((id: number) => {
    engineRef.current?.setVideoQuality(id);
  }, []);

  const stop = useCallback(() => {
    if (progressSyncTimerRef.current) {
      clearInterval(progressSyncTimerRef.current);
      progressSyncTimerRef.current = null;
    }
    engineRef.current?.destroy();
    setCurrentSource(null);
    setPlaybackState('idle');
    setError(null);
  }, []);

  // Limpeza na desmontagem do componente
  useEffect(() => {
    return () => {
      if (progressSyncTimerRef.current) {
        clearInterval(progressSyncTimerRef.current);
        progressSyncTimerRef.current = null;
      }
      engineRef.current?.destroy();
    };
  }, []);

  return {
    playbackState,
    error,
    stats,
    audioTracks,
    subtitleTracks,
    videoQualities,
    currentSource,
    videoRef,
    loadStream,
    play,
    pause,
    seek,
    setVolume,
    setMuted,
    setAudioTrack,
    setSubtitleTrack,
    setVideoQuality,
    stop,
  };
}
