/**
 * MSPLAY 2.0 - Construtor de Streams e URLs de Reprodução
 * Fase 3D: Integração do Catálogo com o PlayerEngineCore
 *
 * Princípios:
 * 1. Obtenção estrita de credenciais a partir do credentialStorage.
 * 2. Utilização do gateway ativo com resolução dinâmica de DNS e Circuit Breaker.
 * 3. Identificação precisa de contêineres e formatos (HLS .m3u8, TS .ts, MP4 .mp4).
 * 4. NUNCA persistir URLs completas que contenham credenciais no disco ou localStorage.
 * 5. Rejeição de identificadores ou parâmetros malformados.
 */

import type {
  MSPlayLiveChannel,
  MSPlayVodMovie,
  MSPlaySeries,
  MSPlayEpisode,
} from '../types/xtream';
import type { StreamSource } from '../types/player';
import { credentialStorage } from './credentialStorage.ts';
import { xtreamFailover } from './xtreamFailover.ts';

export class StreamUrlBuilder {
  /**
   * Constrói a fonte de reprodução para Canal Ao Vivo (Live TV)
   */
  public static async buildLiveStreamSource(
    channel: MSPlayLiveChannel,
    formatPreference: 'm3u8' | 'ts' = 'm3u8'
  ): Promise<StreamSource> {
    if (!channel || !channel.streamId || channel.streamId <= 0) {
      throw new Error('Canal ao vivo inválido ou streamId inexistente.');
    }

    const creds = await credentialStorage.getCredentials();
    if (!creds || !creds.username || !creds.password) {
      throw new Error('Credenciais da linha Xtream não configuradas na sessão ativa.');
    }

    const gw = xtreamFailover.getActiveGateway();
    const cleanUser = encodeURIComponent(creds.username.trim());
    const cleanPass = encodeURIComponent(creds.password);
    const format = formatPreference === 'ts' ? 'ts' : 'm3u8';

    // Rota padrão comprovada na Fase 3B.1: /live/{user}/{pass}/{stream_id}.m3u8
    const url = `${gw.protocol}://${gw.host}:${gw.port}/live/${cleanUser}/${cleanPass}/${channel.streamId}.${format}`;

    const source: StreamSource = {
      url,
      type: 'live',
      streamId: String(channel.streamId),
      title: channel.name,
      format,
      categoryId: channel.categoryId,
      posterUrl: channel.iconUrl,
    };

    return source;
  }

  /**
   * Constrói a fonte de reprodução para Filme VOD (MP4 progressivo ou HLS)
   */
  public static async buildVodStreamSource(
    movie: MSPlayVodMovie
  ): Promise<StreamSource> {
    if (!movie || !movie.streamId || movie.streamId <= 0) {
      throw new Error('Filme VOD inválido ou streamId inexistente.');
    }

    const creds = await credentialStorage.getCredentials();
    if (!creds || !creds.username || !creds.password) {
      throw new Error('Credenciais da linha Xtream não configuradas na sessão ativa.');
    }

    const gw = xtreamFailover.getActiveGateway();
    const cleanUser = encodeURIComponent(creds.username.trim());
    const cleanPass = encodeURIComponent(creds.password);

    const ext = (movie.containerExtension || 'mp4').toLowerCase().replace(/^\./, '');
    const format: 'm3u8' | 'mp4' | 'ts' = ext === 'm3u8' ? 'm3u8' : ext === 'ts' ? 'ts' : 'mp4';

    // Rota comprovada na Fase 3B.1: /movie/{user}/{pass}/{stream_id}.{ext}
    const url = `${gw.protocol}://${gw.host}:${gw.port}/movie/${cleanUser}/${cleanPass}/${movie.streamId}.${ext}`;

    const source: StreamSource = {
      url,
      type: 'movie',
      streamId: String(movie.streamId),
      title: movie.name,
      format,
      categoryId: movie.categoryId,
      posterUrl: movie.posterUrl,
    };

    return source;
  }

  /**
   * Constrói a fonte de reprodução para Episódio de Série
   */
  public static async buildEpisodeStreamSource(
    episode: MSPlayEpisode,
    series: MSPlaySeries
  ): Promise<StreamSource> {
    if (!episode || !episode.streamId || episode.streamId <= 0) {
      throw new Error('Episódio inválido ou streamId inexistente.');
    }
    if (!series || !series.seriesId) {
      throw new Error('Série associada inválida.');
    }

    const creds = await credentialStorage.getCredentials();
    if (!creds || !creds.username || !creds.password) {
      throw new Error('Credenciais da linha Xtream não configuradas na sessão ativa.');
    }

    const gw = xtreamFailover.getActiveGateway();
    const cleanUser = encodeURIComponent(creds.username.trim());
    const cleanPass = encodeURIComponent(creds.password);

    const ext = (episode.containerExtension || 'mp4').toLowerCase().replace(/^\./, '');
    const format: 'm3u8' | 'mp4' | 'ts' = ext === 'm3u8' ? 'm3u8' : ext === 'ts' ? 'ts' : 'mp4';

    // Rota comprovada na Fase 3B.1: /series/{user}/{pass}/{stream_id}.{ext}
    const url = `${gw.protocol}://${gw.host}:${gw.port}/series/${cleanUser}/${cleanPass}/${episode.streamId}.${ext}`;

    const source: StreamSource = {
      url,
      type: 'series',
      streamId: String(episode.streamId),
      title: `${series.name} - T${episode.seasonNumber}E${episode.episodeNumber}: ${episode.title}`,
      format,
      categoryId: series.categoryId,
      seriesId: String(series.seriesId),
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
      posterUrl: episode.thumbnailUrl || series.posterUrl,
    };

    return source;
  }

  /**
   * Valida integridade e integridade dos parâmetros da fonte de mídia
   */
  public static validateStreamSource(source: StreamSource): boolean {
    if (!source || typeof source !== 'object') return false;
    if (!source.url || (!source.url.startsWith('http://') && !source.url.startsWith('https://'))) {
      return false;
    }
    if (!source.streamId || source.streamId.trim() === '') return false;
    if (!source.title || source.title.trim() === '') return false;
    if (!['live', 'movie', 'series'].includes(source.type)) return false;
    return true;
  }
}
