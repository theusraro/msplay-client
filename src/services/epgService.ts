/**
 * MSPLAY 2.0 - Serviço de EPG Sob Demanda
 * Fase 3D: Programação de Canais Ao Vivo Sem Download de XMLTV de 84MB
 *
 * Princípios:
 * 1. Consulta pontual por `get_short_epg&stream_id=X`.
 * 2. Cache local com TTL curto (10 minutos).
 * 3. Cálculo de programa atual, próximo programa e progresso percentual.
 * 4. Tratamento defensivo de textos codificados em Base64 ou UTF-8.
 */

import { xtreamFailover } from './xtreamFailover.ts';
import { credentialStorage } from './credentialStorage.ts';
import { catalogCache } from './catalogCache.ts';

export interface EpgProgram {
  id: string;
  title: string;
  description?: string;
  start: Date;
  end: Date;
  isNowPlaying: boolean;
  progressPercent: number; // 0 a 100
}

export interface ChannelEpg {
  streamId: number;
  current?: EpgProgram;
  next?: EpgProgram;
  programs: EpgProgram[];
  fetchedAt: number;
}

interface RawEpgListing {
  id?: string | number;
  ep_id?: string | number;
  title?: string;
  lang?: string;
  start?: string;
  end?: string;
  description?: string;
  start_timestamp?: string | number;
  stop_timestamp?: string | number;
  now_playing?: number | string;
}

interface RawShortEpgResponse {
  epg_listings?: RawEpgListing[];
}

const EPG_TTL_MS = 10 * 60 * 1000; // 10 minutos de cache

export class EpgService {
  /**
   * Decodifica com segurança títulos de programas (alguns servidores enviam em Base64)
   */
  public static safeDecode(str?: string): string {
    if (!str) return '';
    const trimmed = str.trim();
    try {
      if (/^[A-Za-z0-9+/=]{8,}$/.test(trimmed) && trimmed.length % 4 === 0) {
        // Testa se decodificação produz caracteres legíveis
        const decoded =
          typeof atob === 'function'
            ? atob(trimmed)
            : typeof (globalThis as Record<string, unknown>).Buffer !== 'undefined'
            ? ((globalThis as unknown as { Buffer: { from: (s: string, e: string) => { toString: (e: string) => string } } }).Buffer.from(trimmed, 'base64').toString('utf8'))
            : trimmed;
        if (decoded && /^[\x20-\x7E\xA0-\xFF\u0100-\uFFFF\s]+$/.test(decoded)) {
          return decoded;
        }
      }
    } catch {
      // Retorna texto original caso falhe
    }
    return trimmed;
  }

  /**
   * Obtém a programação do canal sob demanda
   */
  public static async getChannelEpg(
    streamId: number,
    forceRefresh = false
  ): Promise<ChannelEpg | null> {
    if (!streamId || streamId <= 0) return null;

    const cacheKey = `epg_${streamId}`;

    if (!forceRefresh) {
      const cached = await catalogCache.get<ChannelEpg>(cacheKey);
      if (cached && cached.programs) {
        // Atualiza o cálculo de now_playing e porcentagem em tempo real
        return this.recalculateLiveProgress(cached);
      }
    }

    const creds = await credentialStorage.getCredentials();
    if (!creds || !creds.username || !creds.password) {
      return null;
    }

    const gateway = xtreamFailover.getActiveGateway();
    const url = xtreamFailover.buildApiUrl(
      'get_short_epg',
      { stream_id: streamId, limit: 4 },
      creds,
      gateway
    );

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);

      if (!res.ok) {
        return null;
      }

      const raw: RawShortEpgResponse = await res.json();
      if (!raw || !Array.isArray(raw.epg_listings) || raw.epg_listings.length === 0) {
        return null;
      }

      const now = Date.now();
      const programs: EpgProgram[] = [];

      for (const item of raw.epg_listings) {
        let startMs = 0;
        let endMs = 0;

        if (item.start_timestamp) {
          startMs = Number(item.start_timestamp) * 1000;
        } else if (item.start) {
          startMs = new Date(item.start).getTime();
        }

        if (item.stop_timestamp) {
          endMs = Number(item.stop_timestamp) * 1000;
        } else if (item.end) {
          endMs = new Date(item.end).getTime();
        }

        if (!startMs || !endMs || endMs <= startMs) continue;

        const isNowPlaying = now >= startMs && now < endMs;
        let progressPercent = 0;
        if (isNowPlaying) {
          progressPercent = Math.min(100, Math.max(0, Math.round(((now - startMs) / (endMs - startMs)) * 100)));
        } else if (now >= endMs) {
          progressPercent = 100;
        }

        programs.push({
          id: String(item.id || item.ep_id || `${streamId}_${startMs}`),
          title: this.safeDecode(item.title) || 'Programa sem título',
          description: this.safeDecode(item.description) || undefined,
          start: new Date(startMs),
          end: new Date(endMs),
          isNowPlaying,
          progressPercent,
        });
      }

      // Ordena por horário de início
      programs.sort((a, b) => a.start.getTime() - b.start.getTime());

      const current = programs.find(p => p.isNowPlaying) || programs[0];
      const nextIndex = current ? programs.indexOf(current) + 1 : 1;
      const next = programs[nextIndex];

      const result: ChannelEpg = {
        streamId,
        current,
        next,
        programs,
        fetchedAt: Date.now(),
      };

      await catalogCache.set(cacheKey, result, EPG_TTL_MS);
      return result;
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  /**
   * Recalcula progresso em tempo real a partir do cache
   */
  private static recalculateLiveProgress(cached: ChannelEpg): ChannelEpg {
    const now = Date.now();
    const updatedPrograms = cached.programs.map(p => {
      const startMs = new Date(p.start).getTime();
      const endMs = new Date(p.end).getTime();
      const isNowPlaying = now >= startMs && now < endMs;
      let progressPercent = 0;
      if (isNowPlaying) {
        progressPercent = Math.min(100, Math.max(0, Math.round(((now - startMs) / (endMs - startMs)) * 100)));
      } else if (now >= endMs) {
        progressPercent = 100;
      }
      return {
        ...p,
        isNowPlaying,
        progressPercent,
      };
    });

    const current = updatedPrograms.find(p => p.isNowPlaying) || updatedPrograms[0];
    const nextIndex = current ? updatedPrograms.indexOf(current) + 1 : 1;
    const next = updatedPrograms[nextIndex];

    return {
      ...cached,
      current,
      next,
      programs: updatedPrograms,
    };
  }
}
