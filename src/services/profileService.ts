import { supabase } from '@/config/supabase';
import {
  UserProfile,
  CreateProfileResult,
  VerifyPinResult,
  GenericProfileMutationResult,
  WatchHistoryItem,
  ProfileFavorite,
  ProfilePreferences
} from '@/types/profile';

/**
 * Consulta todos os perfis da conta autenticada via View Segura (sem expor pin_hash)
 */
export async function fetchUserProfiles(): Promise<{ ok: boolean; profiles?: UserProfile[]; error?: string }> {
  try {
    const { data, error } = await supabase
      .from('v_user_profiles')
      .select('*')
      .order('is_main', { ascending: false })
      .order('created_at', { ascending: true });

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, profiles: (data as unknown as UserProfile[]) || [] };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha ao buscar perfis.' };
  }
}

/**
 * Criação transacional de perfil (máximo 5 por conta)
 */
export async function createProfile(
  name: string,
  avatarId = 'avatar_01',
  isKids = false
): Promise<CreateProfileResult> {
  try {
    const { data, error } = await supabase.rpc('create_user_profile', {
      p_name: name,
      p_avatar_id: avatarId,
      p_is_kids: isKids
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as CreateProfileResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao criar perfil.'
    };
  }
}

/**
 * Atualização dos metadados e preferências do perfil
 */
export async function updateProfile(
  profileId: string,
  name: string,
  avatarId: string,
  isKids: boolean,
  preferences?: ProfilePreferences
): Promise<GenericProfileMutationResult> {
  try {
    const { data, error } = await supabase.rpc('update_user_profile', {
      p_profile_id: profileId,
      p_name: name,
      p_avatar_id: avatarId,
      p_is_kids: isKids,
      p_preferences: preferences || null
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as GenericProfileMutationResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao atualizar perfil.'
    };
  }
}

/**
 * Exclusão de perfil (impede exclusão do perfil principal)
 */
export async function deleteProfile(profileId: string): Promise<GenericProfileMutationResult> {
  try {
    const { data, error } = await supabase.rpc('delete_user_profile', {
      p_profile_id: profileId
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as GenericProfileMutationResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao excluir perfil.'
    };
  }
}

/**
 * Validação exclusiva do PIN no servidor com proteção contra brute-force
 */
export async function verifyProfilePin(profileId: string, pin: string): Promise<VerifyPinResult> {
  try {
    const { data, error } = await supabase.rpc('verify_profile_pin', {
      p_profile_id: profileId,
      p_pin: pin
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as VerifyPinResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Falha na validação do PIN.'
    };
  }
}

/**
 * Definição ou alteração do PIN de 4 dígitos via hash bcrypt no servidor
 */
export async function setProfilePin(
  profileId: string,
  newPin: string,
  oldPin?: string
): Promise<GenericProfileMutationResult> {
  try {
    const { data, error } = await supabase.rpc('set_profile_pin', {
      p_profile_id: profileId,
      p_new_pin: newPin,
      p_old_pin: oldPin || null
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as GenericProfileMutationResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao definir PIN.'
    };
  }
}

/**
 * Remoção de PIN mediante confirmação do PIN atual
 */
export async function removeProfilePin(profileId: string, pin: string): Promise<GenericProfileMutationResult> {
  try {
    const { data, error } = await supabase.rpc('remove_profile_pin', {
      p_profile_id: profileId,
      p_pin: pin
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return data as GenericProfileMutationResult;
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Erro ao remover PIN.'
    };
  }
}

/**
 * Autorização prévia de reprodução no plano de controle (Supabase)
 * Verifica se o perfil ativo possui permissão parental para reproduzir o conteúdo
 */
export async function authorizePlayback(params: {
  profileId: string;
  contentType: 'movie' | 'series' | 'live';
  streamId: string;
  categoryId?: string;
}): Promise<{ ok: boolean; status?: string; message?: string }> {
  try {
    const { data, error } = await supabase.rpc('authorize_playback', {
      p_profile_id: params.profileId,
      p_content_type: params.contentType,
      p_stream_id: params.streamId,
      p_category_id: params.categoryId || null
    });

    if (error) {
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return (data as { ok: boolean; status: string; message: string }) || { ok: true, status: 'authorized' };
  } catch (err: unknown) {
    return { ok: false, status: 'UNEXPECTED_ERROR', message: err instanceof Error ? err.message : 'Erro na autorização.' };
  }
}

/**
 * Salva progresso de reprodução com versionamento controlado pelo PostgreSQL
 */
export async function saveWatchProgress(params: {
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
  playbackSessionId?: string;
  sessionSeq?: number;
  isSeek?: boolean;
}): Promise<{ ok: boolean; status?: string; serverVersion?: number; error?: string }> {
  try {
    const { data, error } = await supabase.rpc('save_watch_progress', {
      p_profile_id: params.profileId,
      p_content_type: params.contentType,
      p_stream_id: params.streamId,
      p_title: params.title,
      p_poster_url: params.posterUrl || '',
      p_duration_seconds: params.durationSeconds,
      p_progress_seconds: params.progressSeconds,
      p_series_id: params.seriesId || null,
      p_season_number: params.seasonNumber || null,
      p_episode_number: params.episodeNumber || null,
      p_category_id: params.categoryId || null,
      p_playback_session_id: params.playbackSessionId || null,
      p_session_seq: params.sessionSeq ?? 0,
      p_is_seek: params.isSeek ?? false
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    if (data && typeof data === 'object') {
      const res = data as { ok?: boolean; status?: string; server_version?: number; message?: string };
      if (res.ok === false) {
        return { ok: false, status: res.status, error: res.message };
      }
      return { ok: true, status: 'saved', serverVersion: res.server_version };
    }

    return { ok: true, status: 'saved' };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao salvar progresso.' };
  }
}

/**
 * Consulta histórico de reprodução ordenado pelos mais recentes
 */
export async function fetchWatchHistory(profileId: string): Promise<{ ok: boolean; history?: WatchHistoryItem[]; error?: string }> {
  try {
    const { data, error } = await supabase
      .from('watch_history')
      .select('*')
      .eq('profile_id', profileId)
      .order('last_watched_at', { ascending: false })
      .limit(50);

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, history: (data as WatchHistoryItem[]) || [] };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao buscar histórico.' };
  }
}

/**
 * Consulta favoritos do perfil ativo
 */
export async function fetchProfileFavorites(profileId: string): Promise<{ ok: boolean; favorites?: ProfileFavorite[]; error?: string }> {
  try {
    const { data, error } = await supabase
      .from('profile_favorites')
      .select('*')
      .eq('profile_id', profileId)
      .order('created_at', { ascending: false });

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, favorites: (data as ProfileFavorite[]) || [] };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao buscar favoritos.' };
  }
}

/**
 * Adiciona um item aos favoritos do perfil
 */
export async function addProfileFavorite(params: {
  profileId: string;
  contentType: 'movie' | 'series' | 'live';
  streamId: string;
  title: string;
  posterUrl?: string;
  categoryId?: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return { ok: false, error: 'Usuário não autenticado.' };
    }

    const { error } = await supabase.from('profile_favorites').insert({
      user_id: user.id,
      profile_id: params.profileId,
      content_type: params.contentType,
      stream_id: String(params.streamId),
      title: params.title,
      poster_url: params.posterUrl || null,
      category_id: params.categoryId ? String(params.categoryId) : null,
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao adicionar favorito.' };
  }
}

/**
 * Remove um item dos favoritos do perfil
 */
export async function removeProfileFavorite(
  profileId: string,
  contentType: 'movie' | 'series' | 'live',
  streamId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('profile_favorites')
      .delete()
      .eq('profile_id', profileId)
      .eq('content_type', contentType)
      .eq('stream_id', String(streamId));

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao remover favorito.' };
  }
}
