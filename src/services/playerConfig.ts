import { PlayerBufferProfile, PlayerCapabilities } from '@/types/player';
import { detectPlatform } from '@/hooks/useDeviceSession';
import Hls from 'hls.js';

// Perfis padrão de Buffer e Memória
export const LIVE_BUFFER_PROFILE: PlayerBufferProfile = {
  maxBufferLength: 8,
  maxMaxBufferLength: 15,
  maxBufferSize: 10 * 1024 * 1024, // 10MB
  backBufferLength: 0, // Desativa backbuffer em live para poupar RAM na TV
  lowLatencyMode: false,
  enableWorker: true,
};

export const VOD_BUFFER_PROFILE: PlayerBufferProfile = {
  maxBufferLength: 15,
  maxMaxBufferLength: 30,
  maxBufferSize: 20 * 1024 * 1024, // 20MB
  backBufferLength: 10, // 10s de buffer anterior para rewinds rápidos
  lowLatencyMode: false,
  enableWorker: true,
};

// Perfis reduzidos para Smart TVs com pouca memória (Low-End Devices)
export const TV_LIVE_BUFFER_PROFILE: PlayerBufferProfile = {
  maxBufferLength: 6,
  maxMaxBufferLength: 10,
  maxBufferSize: 8 * 1024 * 1024, // 8MB
  backBufferLength: 0,
  lowLatencyMode: false,
  enableWorker: true,
};

export const TV_VOD_BUFFER_PROFILE: PlayerBufferProfile = {
  maxBufferLength: 10,
  maxMaxBufferLength: 20,
  maxBufferSize: 12 * 1024 * 1024, // 12MB
  backBufferLength: 5,
  lowLatencyMode: false,
  enableWorker: true,
};

export interface PlayerRetryConfig {
  maxAttempts: number;
  initialDelayMs: number;
  maxDelayMs: number;
  backoffFactor: number;
  stallTimeoutMs: number;
}

export const DEFAULT_RETRY_CONFIG: PlayerRetryConfig = {
  maxAttempts: 3,
  initialDelayMs: 1000,
  maxDelayMs: 6000,
  backoffFactor: 2,
  stallTimeoutMs: 6000,
};

/**
 * Obtém o perfil de buffer apropriado com base no tipo de conteúdo e plataforma
 */
export function getBufferProfile(
  contentType: 'live' | 'movie' | 'series',
  customOverride?: Partial<PlayerBufferProfile>
): PlayerBufferProfile {
  const isTV = detectPlatform() === 'android_tv';

  let baseProfile: PlayerBufferProfile;
  if (contentType === 'live') {
    baseProfile = isTV ? { ...TV_LIVE_BUFFER_PROFILE } : { ...LIVE_BUFFER_PROFILE };
  } else {
    baseProfile = isTV ? { ...TV_VOD_BUFFER_PROFILE } : { ...VOD_BUFFER_PROFILE };
  }

  if (customOverride) {
    return { ...baseProfile, ...customOverride };
  }

  return baseProfile;
}

/**
 * Detecta as capacidades de reprodução de mídia do ambiente
 */
export function detectPlayerCapabilities(video?: HTMLVideoElement | null): PlayerCapabilities {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';

  const isSafari =
    ua.includes('safari') && !ua.includes('chrome') && !ua.includes('android');
  const isIOS =
    /ipad|iphone|ipod/.test(ua) ||
    (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1 && ua.includes('macintosh'));
  const isAndroidTV = detectPlatform() === 'android_tv';

  const testVideo = video || (typeof document !== 'undefined' ? document.createElement('video') : null);

  let canUseNativeHls = false;
  if (testVideo) {
    const nativeCheck = testVideo.canPlayType('application/vnd.apple.mpegurl');
    canUseNativeHls = nativeCheck === 'probably' || nativeCheck === 'maybe';
  }

  // Em iOS/Safari nativo, Hls.js não roda com MSE nativo; o elemento de vídeo é nativo.
  // Em navegadores Chromium/Android, Hls.isSupported() verifica suporte a MediaSource.
  const canUseHlsJs = typeof Hls !== 'undefined' && typeof Hls.isSupported === 'function' && Hls.isSupported();

  return {
    canUseNativeHls,
    canUseHlsJs,
    isSafari,
    isIOS,
    isAndroidTV,
  };
}
