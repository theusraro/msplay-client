import { UserProfile } from '@/types/profile';
import { authorizePlayback, saveWatchProgress, fetchWatchHistory, fetchProfileFavorites } from '@/services/profileService';

export interface PlaybackSession {
  sessionId: string;
  seq: number;
}

const activeSessions = new Map<string, PlaybackSession>();

function getOrCreatePlaybackSession(streamKey: string): PlaybackSession {
  let session = activeSessions.get(streamKey);
  if (!session) {
    session = {
      sessionId: crypto.randomUUID(),
      seq: 0,
    };
    activeSessions.set(streamKey, session);
  }
  return session;
}

export function resetPlaybackSession(streamKey: string): void {
  activeSessions.delete(streamKey);
}

/**
 * Validação prévia de autorização de reprodução com controle parental
 */
export async function verifyPlaybackAccess(
  profile: UserProfile,
  params: {
    contentType: 'movie' | 'series' | 'live';
    streamId: string;
    categoryId?: string;
  }
): Promise<{ allowed: boolean; status: string; message: string }> {
  // Se for perfil Kids e a categoria estiver na lista local de bloqueios de preferências
  if (profile.is_kids && params.categoryId) {
    const blockedList = profile.preferences?.blocked_categories || [];
    if (blockedList.includes(params.categoryId)) {
      return {
        allowed: false,
        status: 'parental_blocked',
        message: 'Reprodução bloqueada pelo controle parental (Perfil Kids).',
      };
    }
  }

  // Validação no servidor via RPC authorize_playback
  const res = await authorizePlayback({
    profileId: profile.id,
    contentType: params.contentType,
    streamId: params.streamId,
    categoryId: params.categoryId,
  });

  if (!res.ok || res.status === 'parental_blocked') {
    return {
      allowed: false,
      status: res.status || 'parental_blocked',
      message: res.message || 'Reprodução não autorizada pelo controle parental.',
    };
  }

  return {
    allowed: true,
    status: 'authorized',
    message: 'Reprodução autorizada com sucesso.',
  };
}

/**
 * Salva progresso com controle de sessão e sequência para garantir ordenação correta no PostgreSQL
 */
export async function syncWatchProgress(params: {
  profileId: string;
  contentType: 'movie' | 'series' | 'live';
  streamId: string;
  title: string;
  posterUrl?: string;
  durationSeconds: number;
  progressSeconds: number;
  seriesId?: string;
  seasonNumber?: number;
  episodeNumber?: number;
  categoryId?: string;
  isSeek?: boolean;
}): Promise<{ ok: boolean; status?: string; serverVersion?: number; error?: string }> {
  const streamKey = `${params.profileId}:${params.contentType}:${params.streamId}`;
  const session = getOrCreatePlaybackSession(streamKey);
  session.seq += 1;

  return await saveWatchProgress({
    ...params,
    playbackSessionId: session.sessionId,
    sessionSeq: session.seq,
    isSeek: params.isSeek ?? false,
  });
}

export { fetchWatchHistory, fetchProfileFavorites };
