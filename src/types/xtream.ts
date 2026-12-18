/**
 * MSPLAY 2.0 - Tipos e Contratos Xtream Codes & Modelos Internos
 * Fase 3C: Catálogo, Failover e Armazenamento Seguro
 */

// ==========================================
// 1. Contratos Brutos da API Xtream Codes
// ==========================================

export interface XtreamUserInfo {
  username: string;
  status: string;
  auth: number;
  exp_date?: string;
  is_trial?: string;
  active_cons?: string;
  created_at?: string;
  max_connections?: string;
  allowed_output_formats?: string[];
}

export interface XtreamServerInfo {
  url?: string;
  port?: string;
  https_port?: string;
  server_protocol?: string;
  rtmp_port?: string;
  timezone?: string;
  timestamp_now?: number;
}

export interface XtreamAuthResponse {
  user_info?: XtreamUserInfo;
  server_info?: XtreamServerInfo;
}

export interface XtreamCategory {
  category_id: string;
  category_name: string;
  parent_id?: number;
}

export interface XtreamStream {
  num?: number;
  name: string;
  stream_type?: string;
  stream_id: number;
  stream_icon?: string;
  epg_channel_id?: string;
  added?: string;
  category_id: string;
  custom_sid?: string;
  tv_archive?: number;
  direct_source?: string;
  tv_archive_duration?: number;
}

export interface XtreamVodStream {
  num?: number;
  name: string;
  stream_type?: string;
  stream_id: number;
  stream_icon?: string;
  rating?: string | number;
  rating_5based?: number;
  added?: string;
  category_id: string;
  container_extension?: string;
  custom_sid?: string;
  direct_source?: string;
}

export interface XtreamSeriesItem {
  num?: number;
  name: string;
  series_id: number;
  cover?: string;
  plot?: string;
  cast?: string;
  director?: string;
  genre?: string;
  releaseDate?: string;
  last_modified?: string;
  rating?: string | number;
  rating_5based?: number;
  backdrop_path?: string[];
  youtube_trailer?: string;
  episode_run_time?: string;
  category_id: string;
}

export interface XtreamEpisode {
  id: string;
  episode_num: number | string;
  title: string;
  container_extension: string;
  info?: {
    duration_secs?: number;
    duration?: string;
    plot?: string;
    rating?: number | string;
    releasedate?: string;
    movie_image?: string;
  };
  custom_sid?: string;
  added?: string;
  season?: number | string;
  direct_source?: string;
}

export interface XtreamVodInfoResponse {
  info?: {
    movie_image?: string;
    tmdb_id?: string;
    name?: string;
    o_name?: string;
    cover_big?: string;
    releasedate?: string;
    episode_run_time?: string | number;
    duration_secs?: number;
    duration?: string;
    genre?: string;
    plot?: string;
    cast?: string;
    director?: string;
    rating?: string | number;
    country?: string;
  };
  movie_data?: {
    stream_id?: number;
    name?: string;
    container_extension?: string;
    category_id?: string;
  };
}

export interface XtreamSeriesInfoResponse {
  seasons?: Array<{
    air_date?: string;
    episode_count?: number;
    id?: number;
    name?: string;
    overview?: string;
    season_number?: number;
    vote_average?: number;
    cover?: string;
    cover_big?: string;
  }>;
  info?: {
    name?: string;
    cover?: string;
    plot?: string;
    cast?: string;
    director?: string;
    genre?: string;
    releaseDate?: string;
    rating?: string | number;
    backdrop_path?: string[];
    youtube_trailer?: string;
    episode_run_time?: string;
    category_id?: string;
  };
  episodes?: Record<string, XtreamEpisode[]>;
}

// ==========================================
// 2. Modelos Internos Normalizados do MSPLAY
// ==========================================

export type MediaCategoryType = 'live' | 'vod' | 'series';

export interface MSPlayCategory {
  id: string;
  name: string;
  type: MediaCategoryType;
  parentId?: number;
}

export interface MSPlayLiveChannel {
  id: string; // formato: live_${stream_id}
  streamId: number;
  name: string;
  categoryId: string;
  categoryName?: string;
  iconUrl?: string;
  epgChannelId?: string;
  hasArchive: boolean;
  archiveDurationHours: number;
}

export interface MSPlayVodMovie {
  id: string; // formato: vod_${stream_id}
  streamId: number;
  name: string;
  categoryId: string;
  categoryName?: string;
  posterUrl?: string;
  rating?: number;
  year?: string;
  containerExtension: string;
  durationSecs?: number;
  plot?: string;
  genre?: string;
  director?: string;
  cast?: string;
}

export interface MSPlaySeries {
  id: string; // formato: series_${series_id}
  seriesId: number;
  name: string;
  categoryId: string;
  categoryName?: string;
  posterUrl?: string;
  backdropUrl?: string;
  rating?: number;
  year?: string;
  plot?: string;
  genre?: string;
  cast?: string;
  director?: string;
  totalSeasons?: number;
  seasons?: MSPlaySeason[];
}

export interface MSPlaySeason {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  episodes?: MSPlayEpisode[];
}

export interface MSPlayEpisode {
  id: string; // formato: ep_${series_id}_${season}_${episode_num}
  streamId: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  containerExtension: string;
  durationSecs?: number;
  plot?: string;
  thumbnailUrl?: string;
  rating?: number;
}

// ==========================================
// 3. Tipos de Credenciais e Segurança
// ==========================================

export interface XtreamCredentials {
  serverUrl: string;
  port?: string;
  username: string;
  password: string;
}

/**
 * Credenciais do usuário final (desacopladas do servidor/DNS, que é gerido pelo MSPLAY)
 */
export interface XtreamUserCredentials {
  username: string;
  password: string;
}

export type ConnectionStatus = 'idle' | 'testing' | 'success' | 'error';

export interface DiagnosticResult {
  ok: boolean;
  type: 'success' | 'auth_error' | 'network_or_cors' | 'invalid_url';
  message: string;
  details?: string;
}

// ==========================================
// 4. Arquitetura de Failover & Circuit Breaker
// ==========================================

export type GatewayStatus = 'active' | 'degraded' | 'quarantine';

export interface XtreamGateway {
  id: string;
  host: string;
  port: number;
  protocol: 'http' | 'https';
  weight: number;
  status: GatewayStatus;
  consecutiveFailures: number;
  lastLatencyMs?: number;
  lastSuccessTimestamp?: number;
  lastFailureTimestamp?: number;
  quarantineUntil?: number;
}

export type FailoverErrorCategory =
  | 'AUTH_ERROR'       // 401, 403, auth: 0, conta expirada (NÃO aciona troca de servidor)
  | 'NETWORK_ERROR'    // Connection refused, TCP timeout, DNS failure
  | 'TIMEOUT_ERROR'    // Request timeout excedido (>3s ou >5s)
  | 'CATALOG_ERROR'    // Resposta malformada ou 500 do backend do portal
  | 'CDN_ERROR';       // Erro específico na borda de entrega de chunks

export interface FailoverEvaluation {
  shouldSwitchGateway: boolean;
  errorCategory: FailoverErrorCategory;
  reason: string;
}
