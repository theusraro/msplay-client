export type PlayerEngine = 'native' | 'hlsjs';

export type PlaybackState =
  | 'idle'
  | 'authorizing'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

export type PlayerErrorCategory =
  | 'network'
  | 'media'
  | 'parental'
  | 'unsupported'
  | 'aborted'
  | 'unknown';

export interface PlayerError {
  code: string;
  category: PlayerErrorCategory;
  message: string;
  details?: string;
  isRecoverable: boolean;
  httpStatus?: number;
}

export interface PlayerCapabilities {
  canUseNativeHls: boolean;
  canUseHlsJs: boolean;
  isSafari: boolean;
  isIOS: boolean;
  isAndroidTV: boolean;
}

export interface AudioTrack {
  id: number;
  name: string;
  lang?: string;
  default?: boolean;
}

export interface SubtitleTrack {
  id: number;
  name: string;
  lang?: string;
  default?: boolean;
}

export interface VideoQuality {
  id: number; // -1 para Auto no HLS
  name: string;
  width?: number;
  height?: number;
  bitrate?: number;
}

export interface PlayerStats {
  bufferedSeconds: number;
  currentTime: number;
  duration: number;
  bandwidthEstimate?: number;
  droppedFrames?: number;
}

export interface PlayerBufferProfile {
  maxBufferLength: number;
  maxMaxBufferLength: number;
  maxBufferSize: number;
  backBufferLength: number;
  lowLatencyMode: boolean;
  enableWorker: boolean;
}

export interface StreamSource {
  url: string;
  type: 'live' | 'movie' | 'series';
  streamId: string;
  title: string;
  format?: 'm3u8' | 'ts' | 'mp4';
  categoryId?: string;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  initialProgressSeconds?: number;
  posterUrl?: string;
}
