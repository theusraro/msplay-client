import { isAuthApiError, isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase } from '@/config/supabase';
import { RegisterRpcResult, RevokeRpcResult, VerifyRpcResult } from '@/types/device';
import { validateRegisterPayload, validateRevokePayload, validateVerifyPayload } from './deviceValidation';
import { recordTransientFailure, resetNetworkTolerance } from './networkTolerance';

export async function registerDevice(
  fingerprintHash: string,
  deviceName: string,
  platform: string,
  refreshAttempted = false
): Promise<RegisterRpcResult> {
  try {
    const { data, error } = await supabase.rpc('register_device_session', {
      p_fingerprint_hash: fingerprintHash,
      p_device_name: deviceName,
      p_platform: platform
    });

    if (error) {
      if (error.code === '28000' || error.message?.includes('28000')) {
        if (!refreshAttempted) {
          try {
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (!refreshError) {
              return registerDevice(fingerprintHash, deviceName, platform, true);
            }
          } catch {
            // Falha na renovação
          }
        }
        return { ok: false, status: 'UNEXPECTED_ERROR', message: 'Acesso negado: sessão não autenticada.' };
      }
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return validateRegisterPayload(data);
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Falha na comunicação de registro.'
    };
  }
}

export async function revokeDevice(deviceId: string, refreshAttempted = false): Promise<RevokeRpcResult> {
  try {
    const { data, error } = await supabase.rpc('revoke_device_session', {
      p_device_id: deviceId
    });

    if (error) {
      if ((error.code === '28000' || error.message?.includes('28000')) && !refreshAttempted) {
        try {
          const { error: refreshError } = await supabase.auth.refreshSession();
          if (!refreshError) {
            return revokeDevice(deviceId, true);
          }
        } catch {
          // Falha na renovação
        }
      }
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    return validateRevokePayload(data, deviceId);
  } catch (err: unknown) {
    return {
      ok: false,
      status: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Falha na comunicação de revogação.'
    };
  }
}

export async function listUserDevices(): Promise<{
  ok: boolean;
  devices?: Array<{
    id: string;
    device_name: string | null;
    platform: string;
    last_seen_at: string;
    revoked_at: string | null;
  }>;
  error?: string;
}> {
  try {
    const { data, error } = await supabase
      .from('device_sessions')
      .select('id, device_name, platform, last_seen_at, revoked_at')
      .order('last_seen_at', { ascending: false });

    if (error) {
      return { ok: false, error: error.message };
    }

    return { ok: true, devices: data || [] };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Erro ao listar dispositivos da conta.' };
  }
}

export async function verifyDeviceSession(
  userId: string,
  deviceId: string,
  fingerprintHash: string,
  signal?: AbortSignal,
  refreshAttempted = false
): Promise<VerifyRpcResult> {
  try {
    let query = supabase.rpc('verify_device_session', {
      p_device_id: deviceId,
      p_fingerprint_hash: fingerprintHash
    });

    if (signal) {
      query = query.abortSignal(signal);
    }

    const { data, error } = await query;

    if (error) {
      // 1. Falha de contexto de autenticação: SQLSTATE 28000
      if (error.code === '28000' || error.message?.includes('28000')) {
        if (!refreshAttempted) {
          try {
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (!refreshError) {
              return verifyDeviceSession(userId, deviceId, fingerprintHash, signal, true);
            }

            if (isAuthApiError(refreshError) && refreshError.code === 'invalid_grant') {
              return { ok: false, status: 'AUTH_FAILED', message: 'Sessão revogada definitivamente no servidor.' };
            }

            if (isAuthRetryableFetchError(refreshError) || (refreshError as { status?: number }).status === 0) {
              recordTransientFailure(userId, deviceId);
              return { ok: false, status: 'NETWORK_ERROR', message: 'Falha de rede durante renovação de credencial.' };
            }

            return { ok: false, status: 'AUTH_FAILED', message: refreshError.message };
          } catch {
            recordTransientFailure(userId, deviceId);
            return { ok: false, status: 'NETWORK_ERROR', message: 'Exceção de rede ao renovar sessão.' };
          }
        }
        return { ok: false, status: 'AUTH_FAILED', message: 'Sessão não autorizada após tentativa de refresh.' };
      }

      // 2. Erro de permissão do banco (SQLSTATE 42501): NUNCA fazer refresh e NUNCA consumir tolerância de rede
      if (error.code === '42501') {
        return { ok: false, status: 'SERVER_ERROR', message: 'Permissão negada no banco de dados (SQLSTATE 42501).' };
      }

      // 3. HTTP 5xx: Servidor temporariamente indisponível
      const httpStatus = (error as { status?: number }).status;
      if (httpStatus && httpStatus >= 500 && httpStatus <= 599) {
        recordTransientFailure(userId, deviceId);
        return { ok: false, status: 'SERVER_ERROR', message: `Servidor indisponível (HTTP ${httpStatus}).` };
      }

      // 4. HTTP 4xx permanente
      if (httpStatus && httpStatus >= 400 && httpStatus < 500) {
        return { ok: false, status: 'SERVER_ERROR', message: `Erro de requisição permanente (HTTP ${httpStatus}).` };
      }

      recordTransientFailure(userId, deviceId);
      return { ok: false, status: 'SERVER_ERROR', message: error.message };
    }

    const validated = validateVerifyPayload(data, deviceId);

    if (validated.ok && validated.status === 'active') {
      resetNetworkTolerance(userId, deviceId);
    } else if (!validated.ok && validated.status === 'inconsistent_state') {
      recordTransientFailure(userId, deviceId);
    }

    return validated;
  } catch (err: unknown) {
    if (signal?.aborted) {
      return { ok: false, status: 'UNEXPECTED_ERROR', message: 'Verificação cancelada.' };
    }

    if (err instanceof TypeError || (typeof err === 'object' && err !== null && (err as { status?: number }).status === 0)) {
      recordTransientFailure(userId, deviceId);
      return { ok: false, status: 'NETWORK_ERROR', message: 'Falha física de rede, DNS ou timeout.' };
    }

    recordTransientFailure(userId, deviceId);
    return { ok: false, status: 'UNEXPECTED_ERROR', message: err instanceof Error ? err.message : 'Exceção não tratada na verificação.' };
  }
}
