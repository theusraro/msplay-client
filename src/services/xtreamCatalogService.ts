/**
 * MSPLAY 2.0 - Serviço de Catálogo Normalizado Xtream Codes
 * Fase 3C: Catálogo Segmentado por Categoria, Cache Multi-Camadas e Failover Integrado
 *
 * Princípios do Catálogo:
 * 1. Consultas cirúrgicas por `category_id` (economia de até 1.500x de payload).
 * 2. NUNCA baixa o M3U de 84MB por padrão.
 * 3. Detalhes de filmes e séries obtidos sob demanda.
 * 4. Modelos normalizados MSPLAY independentes de formatos de terceiros.
 * 5. Integração com Circuit Breaker e Failover transparente.
 * 6. Cache multi-camadas com TTL e prevenção de vazamento de credenciais.
 */

import type {
  MediaCategoryType,
  MSPlayCategory,
  MSPlayLiveChannel,
  MSPlayVodMovie,
  MSPlaySeries,
  MSPlaySeason,
  XtreamCategory,
  XtreamStream,
  XtreamVodStream,
  XtreamSeriesItem,
  XtreamVodInfoResponse,
  XtreamSeriesInfoResponse,
  XtreamAuthResponse,
} from '../types/xtream';
import { xtreamFailover, XtreamFailoverManager } from './xtreamFailover.ts';
import { catalogCache, type ICatalogCache } from './catalogCache.ts';
import { credentialStorage, type ICredentialStorage, CredentialSanitizer } from './credentialStorage.ts';

export const CATALOG_TTL = {
  CATEGORIES: 12 * 60 * 60 * 1000,       // 12 horas
  LIVE_STREAMS: 30 * 60 * 1000,          // 30 minutos
  VOD_STREAMS: 2 * 60 * 60 * 1000,       // 2 horas
  SERIES_STREAMS: 2 * 60 * 60 * 1000,    // 2 horas
  DETAILS: 24 * 60 * 60 * 1000,          // 24 horas
};

export class XtreamCatalogService {
  private failover: XtreamFailoverManager;
  private cache: ICatalogCache;
  private credsStorage: ICredentialStorage;

  constructor(
    failover: XtreamFailoverManager = xtreamFailover,
    cache: ICatalogCache = catalogCache,
    credsStorage: ICredentialStorage = credentialStorage
  ) {
    this.failover = failover;
    this.cache = cache;
    this.credsStorage = credsStorage;
  }

  // ==========================================
  // 1. Categorias
  // ==========================================

  public async getCategories(
    type: MediaCategoryType,
    forceRefresh = false
  ): Promise<MSPlayCategory[]> {
    const cacheKey = `cat_${type}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlayCategory[]>(cacheKey);
      if (cached && Array.isArray(cached)) {
        return cached;
      }
    }

    const action =
      type === 'live'
        ? 'get_live_categories'
        : type === 'vod'
        ? 'get_vod_categories'
        : 'get_series_categories';

    const rawData = await this.executeRequest<XtreamCategory[]>(action);

    if (!Array.isArray(rawData)) {
      return [];
    }

    const normalized: MSPlayCategory[] = rawData.map(raw => ({
      id: String(raw.category_id),
      name: raw.category_name ? raw.category_name.trim() : 'Sem Nome',
      type,
      parentId: raw.parent_id !== undefined ? Number(raw.parent_id) : undefined,
    }));

    await this.cache.set(cacheKey, normalized, CATALOG_TTL.CATEGORIES);
    return normalized;
  }

  // ==========================================
  // 2. Canais ao Vivo (Live Streams) por Categoria
  // ==========================================

  public async getLiveStreamsByCategory(
    categoryId: string,
    forceRefresh = false
  ): Promise<MSPlayLiveChannel[]> {
    const cleanCategoryId = String(categoryId);
    const cacheKey = `live_cat_${cleanCategoryId}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlayLiveChannel[]>(cacheKey);
      if (cached && Array.isArray(cached)) {
        return cached;
      }
    }

    const rawData = await this.executeRequest<XtreamStream[]>('get_live_streams', {
      category_id: cleanCategoryId,
    });

    if (!Array.isArray(rawData)) {
      return [];
    }

    const normalized: MSPlayLiveChannel[] = rawData.map(s => ({
      id: `live_${s.stream_id}`,
      streamId: Number(s.stream_id),
      name: s.name ? s.name.trim() : `Canal ${s.stream_id}`,
      categoryId: String(s.category_id),
      iconUrl: s.stream_icon || undefined,
      epgChannelId: s.epg_channel_id || undefined,
      hasArchive: Boolean(s.tv_archive && Number(s.tv_archive) > 0),
      archiveDurationHours: s.tv_archive_duration ? Number(s.tv_archive_duration) : 0,
    }));

    await this.cache.set(cacheKey, normalized, CATALOG_TTL.LIVE_STREAMS);
    return normalized;
  }

  // ==========================================
  // 3. Filmes (VOD) por Categoria
  // ==========================================

  public async getVodStreamsByCategory(
    categoryId: string,
    forceRefresh = false
  ): Promise<MSPlayVodMovie[]> {
    const cleanCategoryId = String(categoryId);
    const cacheKey = `vod_cat_${cleanCategoryId}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlayVodMovie[]>(cacheKey);
      if (cached && Array.isArray(cached)) {
        return cached;
      }
    }

    const rawData = await this.executeRequest<XtreamVodStream[]>('get_vod_streams', {
      category_id: cleanCategoryId,
    });

    if (!Array.isArray(rawData)) {
      return [];
    }

    const normalized: MSPlayVodMovie[] = rawData.map(v => {
      let ratingNum: number | undefined;
      if (v.rating !== undefined && v.rating !== null && v.rating !== '') {
        const parsed = Number(v.rating);
        if (!isNaN(parsed)) ratingNum = parsed;
      } else if (v.rating_5based !== undefined) {
        ratingNum = Number(v.rating_5based) * 2;
      }

      return {
        id: `vod_${v.stream_id}`,
        streamId: Number(v.stream_id),
        name: v.name ? v.name.trim() : `Filme ${v.stream_id}`,
        categoryId: String(v.category_id),
        posterUrl: v.stream_icon || undefined,
        rating: ratingNum,
        containerExtension: v.container_extension || 'mp4',
      };
    });

    await this.cache.set(cacheKey, normalized, CATALOG_TTL.VOD_STREAMS);
    return normalized;
  }

  // ==========================================
  // 4. Séries por Categoria
  // ==========================================

  public async getSeriesByCategory(
    categoryId: string,
    forceRefresh = false
  ): Promise<MSPlaySeries[]> {
    const cleanCategoryId = String(categoryId);
    const cacheKey = `series_cat_${cleanCategoryId}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlaySeries[]>(cacheKey);
      if (cached && Array.isArray(cached)) {
        return cached;
      }
    }

    const rawData = await this.executeRequest<XtreamSeriesItem[]>('get_series', {
      category_id: cleanCategoryId,
    });

    if (!Array.isArray(rawData)) {
      return [];
    }

    const normalized: MSPlaySeries[] = rawData.map(s => {
      let ratingNum: number | undefined;
      if (s.rating !== undefined && s.rating !== null && s.rating !== '') {
        const parsed = Number(s.rating);
        if (!isNaN(parsed)) ratingNum = parsed;
      } else if (s.rating_5based !== undefined) {
        ratingNum = Number(s.rating_5based) * 2;
      }

      let year: string | undefined;
      if (s.releaseDate && typeof s.releaseDate === 'string' && s.releaseDate.length >= 4) {
        year = s.releaseDate.substring(0, 4);
      }

      return {
        id: `series_${s.series_id}`,
        seriesId: Number(s.series_id),
        name: s.name ? s.name.trim() : `Série ${s.series_id}`,
        categoryId: String(s.category_id),
        posterUrl: s.cover || undefined,
        backdropUrl: Array.isArray(s.backdrop_path) && s.backdrop_path.length > 0 ? s.backdrop_path[0] : undefined,
        rating: ratingNum,
        year,
        plot: s.plot || undefined,
        genre: s.genre || undefined,
        cast: s.cast || undefined,
        director: s.director || undefined,
      };
    });

    await this.cache.set(cacheKey, normalized, CATALOG_TTL.SERIES_STREAMS);
    return normalized;
  }

  // ==========================================
  // 5. Detalhes de VOD (Sob Demanda)
  // ==========================================

  public async getVodDetails(
    streamId: number,
    forceRefresh = false
  ): Promise<MSPlayVodMovie> {
    const cacheKey = `vod_details_${streamId}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlayVodMovie>(cacheKey);
      if (cached) return cached;
    }

    const raw = await this.executeRequest<XtreamVodInfoResponse>('get_vod_info', {
      vod_id: streamId,
    });

    const info = raw.info || {};
    const movieData = raw.movie_data || {};

    let ratingNum: number | undefined;
    if (info.rating) {
      const parsed = Number(info.rating);
      if (!isNaN(parsed)) ratingNum = parsed;
    }

    let year: string | undefined;
    if (info.releasedate && typeof info.releasedate === 'string' && info.releasedate.length >= 4) {
      year = info.releasedate.substring(0, 4);
    }

    const result: MSPlayVodMovie = {
      id: `vod_${streamId}`,
      streamId,
      name: movieData.name || info.name || `Filme ${streamId}`,
      categoryId: String(movieData.category_id || ''),
      posterUrl: info.cover_big || info.movie_image || undefined,
      rating: ratingNum,
      year,
      containerExtension: movieData.container_extension || 'mp4',
      durationSecs: info.duration_secs ? Number(info.duration_secs) : undefined,
      plot: info.plot || undefined,
      genre: info.genre || undefined,
      director: info.director || undefined,
      cast: info.cast || undefined,
    };

    await this.cache.set(cacheKey, result, CATALOG_TTL.DETAILS);
    return result;
  }

  // ==========================================
  // 6. Detalhes de Séries com Temporadas e Episódios (Sob Demanda)
  // ==========================================

  public async getSeriesDetails(
    seriesId: number,
    forceRefresh = false
  ): Promise<MSPlaySeries> {
    const cacheKey = `series_details_${seriesId}`;

    if (!forceRefresh) {
      const cached = await this.cache.get<MSPlaySeries>(cacheKey);
      if (cached) return cached;
    }

    const raw = await this.executeRequest<XtreamSeriesInfoResponse>('get_series_info', {
      series_id: seriesId,
    });

    const info = raw.info || {};
    const rawSeasons = raw.seasons || [];
    const rawEpisodes = raw.episodes || {};

    let ratingNum: number | undefined;
    if (info.rating) {
      const parsed = Number(info.rating);
      if (!isNaN(parsed)) ratingNum = parsed;
    }

    let year: string | undefined;
    if (info.releaseDate && typeof info.releaseDate === 'string' && info.releaseDate.length >= 4) {
      year = info.releaseDate.substring(0, 4);
    }

    // Mapeamento normalizado de Temporadas e Episódios
    const seasonsMap = new Map<number, MSPlaySeason>();

    // Inicializa temporadas a partir da lista informada
    for (const s of rawSeasons) {
      const sNum = Number(s.season_number ?? 1);
      seasonsMap.set(sNum, {
        seasonNumber: sNum,
        name: s.name || `Temporada ${sNum}`,
        episodeCount: s.episode_count ? Number(s.episode_count) : 0,
        episodes: [],
      });
    }

    // Popula episódios
    for (const [sKey, eps] of Object.entries(rawEpisodes)) {
      const seasonNum = Number(sKey);
      if (!seasonsMap.has(seasonNum)) {
        seasonsMap.set(seasonNum, {
          seasonNumber: seasonNum,
          name: `Temporada ${seasonNum}`,
          episodeCount: eps.length,
          episodes: [],
        });
      }

      const seasonObj = seasonsMap.get(seasonNum)!;
      seasonObj.episodes = eps.map(ep => ({
        id: `ep_${seriesId}_${seasonNum}_${ep.episode_num}`,
        streamId: Number(ep.id),
        seriesId,
        seasonNumber: seasonNum,
        episodeNumber: Number(ep.episode_num),
        title: ep.title ? ep.title.trim() : `Episódio ${ep.episode_num}`,
        containerExtension: ep.container_extension || 'mp4',
        durationSecs: ep.info?.duration_secs ? Number(ep.info.duration_secs) : undefined,
        plot: ep.info?.plot || undefined,
        thumbnailUrl: ep.info?.movie_image || undefined,
        rating: ep.info?.rating ? Number(ep.info.rating) : undefined,
      }));
    }

    const sortedSeasons = Array.from(seasonsMap.values()).sort(
      (a, b) => a.seasonNumber - b.seasonNumber
    );

    const result: MSPlaySeries = {
      id: `series_${seriesId}`,
      seriesId,
      name: info.name ? info.name.trim() : `Série ${seriesId}`,
      categoryId: String(info.category_id || ''),
      posterUrl: info.cover || undefined,
      backdropUrl: Array.isArray(info.backdrop_path) && info.backdrop_path.length > 0 ? info.backdrop_path[0] : undefined,
      rating: ratingNum,
      year,
      plot: info.plot || undefined,
      genre: info.genre || undefined,
      cast: info.cast || undefined,
      director: info.director || undefined,
      totalSeasons: sortedSeasons.length,
      seasons: sortedSeasons,
    };

    await this.cache.set(cacheKey, result, CATALOG_TTL.DETAILS);
    return result;
  }

  // ==========================================
  // 7. Execução Resiliente com Failover
  // ==========================================

  private async executeRequest<T>(
    action: string,
    params: Record<string, string | number> = {},
    attempt = 1
  ): Promise<T> {
    const creds = await this.credsStorage.getCredentials();
    if (!creds || !creds.username || !creds.password) {
      throw new Error('Credenciais Xtream não configuradas ou sessão encerrada.');
    }

    const gateway = this.failover.getActiveGateway();
    const url = this.failover.buildApiUrl(action, params, creds, gateway);
    const sanitizedUrl = this.failover.buildSanitizedApiUrl(action, params, gateway);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000); // 6s timeout para consultas de catálogo
    const startTime = Date.now();

    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          'Accept': 'application/json',
        },
      });

      clearTimeout(timer);
      const latencyMs = Date.now() - startTime;

      if (!response.ok) {
        const evalResult = this.failover.evaluateError(null, response.status);
        this.failover.recordFailure(gateway.id, evalResult.errorCategory);

        if (evalResult.shouldSwitchGateway && attempt < 2) {
          this.failover.rotateGateway(evalResult.reason);
          return this.executeRequest<T>(action, params, attempt + 1);
        }

        throw new Error(
          `Falha ao consultar catálogo (${response.status}): ${evalResult.reason}`
        );
      }

      const bodyText = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        const evalResult = this.failover.evaluateError(new Error('JSON malformado'), 500);
        this.failover.recordFailure(gateway.id, evalResult.errorCategory);
        if (evalResult.shouldSwitchGateway && attempt < 2) {
          this.failover.rotateGateway(evalResult.reason);
          return this.executeRequest<T>(action, params, attempt + 1);
        }
        throw new Error('Resposta do portal Xtream retornou JSON corrompido ou inválido.');
      }

      // Validação de erro de conta ou autenticação
      if (parsed && typeof parsed === 'object') {
        const authResp = parsed as XtreamAuthResponse;
        if (authResp.user_info) {
          if (authResp.user_info.auth === 0 || authResp.user_info.status === 'Expired') {
            this.failover.recordFailure(gateway.id, 'AUTH_ERROR');
            throw new Error('Conta Xtream expirada ou credenciais inválidas.');
          }
        }
      }

      // Sucesso na requisição
      this.failover.recordSuccess(gateway.id, latencyMs);
      return parsed as T;
    } catch (err: unknown) {
      clearTimeout(timer);

      const evalResult = this.failover.evaluateError(err);
      this.failover.recordFailure(gateway.id, evalResult.errorCategory);

      if (evalResult.shouldSwitchGateway && attempt < 2) {
        this.failover.rotateGateway(evalResult.reason);
        return this.executeRequest<T>(action, params, attempt + 1);
      }

      console.error(
        `[XtreamCatalogService] Erro ao consultar ${sanitizedUrl}:`,
        CredentialSanitizer.sanitizeLog(err)
      );
      throw err;
    }
  }
}

// Instância singleton do serviço de catálogo
export const xtreamCatalogService = new XtreamCatalogService();
