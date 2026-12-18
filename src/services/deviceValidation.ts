import type { RegisterRpcResult, RevokeRpcResult, VerifyRpcResult } from '../types/device';

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

export function isValidDeviceId(id: unknown): id is string {
  return typeof id === 'string' && UUID_V4_REGEX.test(id);
}

export function isValidFingerprintHash(hash: unknown): hash is string {
  return typeof hash === 'string' && SHA256_HEX_REGEX.test(hash.toLowerCase().trim());
}

export function validateRegisterPayload(data: unknown): RegisterRpcResult {
  if (typeof data !== 'object' || data === null) {
    return { ok: false, status: 'SERVER_ERROR', message: 'Payload da RPC register nulo ou corrompido.' };
  }
  const p = data as Record<string, unknown>;

  if (p.ok === true && (p.status === 'registered' || p.status === 'active' || p.status === 'reactivated')) {
    if (isValidDeviceId(p.device_id)) {
      return { ok: true, status: p.status, deviceId: p.device_id, message: typeof p.message === 'string' ? p.message : undefined };
    }
    return { ok: false, status: 'SERVER_ERROR', message: 'UUID inválido retornado no registro de dispositivo.' };
  }

  if (p.ok === false && p.status === 'limit_exceeded') {
    const activeCount = typeof p.active_count === 'number' && Number.isInteger(p.active_count) ? p.active_count : 3;
    const maxDevices = typeof p.max_devices === 'number' && Number.isInteger(p.max_devices) ? p.max_devices : 3;
    return { ok: false, status: 'limit_exceeded', activeCount, maxDevices, message: typeof p.message === 'string' ? p.message : undefined };
  }

  if (p.ok === false && p.status === 'subscription_inactive') {
    return {
      ok: false,
      status: 'subscription_inactive',
      subscriptionStatus: typeof p.subscription_status === 'string' ? p.subscription_status : undefined,
      message: typeof p.message === 'string' ? p.message : 'Assinatura inativa ou suspensa.'
    };
  }

  if (p.ok === false && p.status === 'invalid_fingerprint') {
    return { ok: false, status: 'invalid_fingerprint', message: typeof p.message === 'string' ? p.message : undefined };
  }

  return { ok: false, status: 'SERVER_ERROR', message: typeof p.message === 'string' ? p.message : 'Status desconhecido retornado no registro.' };
}

export function validateRevokePayload(data: unknown, requestedDeviceId: string): RevokeRpcResult {
  if (typeof data !== 'object' || data === null) {
    return { ok: false, status: 'SERVER_ERROR', message: 'Payload da RPC revoke nulo ou corrompido.' };
  }
  const p = data as Record<string, unknown>;

  if (p.ok === true && p.status === 'revoked') {
    if (isValidDeviceId(p.device_id) && p.device_id === requestedDeviceId) {
      return { ok: true, status: 'revoked', deviceId: p.device_id, message: typeof p.message === 'string' ? p.message : undefined };
    }
    return { ok: false, status: 'SERVER_ERROR', message: 'UUID revogado diverge do dispositivo solicitado.' };
  }

  if (p.ok === false && (p.status === 'not_found' || p.status === 'invalid_device_id')) {
    return { ok: false, status: p.status, message: typeof p.message === 'string' ? p.message : undefined };
  }

  return { ok: false, status: 'SERVER_ERROR', message: typeof p.message === 'string' ? p.message : 'Status desconhecido retornado na revogação.' };
}

export function validateVerifyPayload(data: unknown, expectedDeviceId: string): VerifyRpcResult {
  if (typeof data !== 'object' || data === null) {
    return { ok: false, status: 'SERVER_ERROR', message: 'Payload nulo ou inválido retornado na verificação.' };
  }
  const p = data as Record<string, unknown>;

  if (p.ok === true && p.status === 'active') {
    if (isValidDeviceId(p.device_id) && p.device_id === expectedDeviceId) {
      return { ok: true, status: 'active', deviceId: p.device_id, message: typeof p.message === 'string' ? p.message : undefined };
    }
    return { ok: false, status: 'SERVER_ERROR', message: 'UUID verificado diverge do solicitado.' };
  }

  if (p.ok === false && p.status === 'revoked') {
    if (isValidDeviceId(p.device_id) && p.device_id === expectedDeviceId) {
      const revokedAt = typeof p.revoked_at === 'string' && !isNaN(Date.parse(p.revoked_at)) ? p.revoked_at : undefined;
      return { ok: false, status: 'revoked', deviceId: p.device_id, revokedAt, message: typeof p.message === 'string' ? p.message : undefined };
    }
    return { ok: false, status: 'SERVER_ERROR', message: 'UUID revogado diverge do solicitado.' };
  }

  if (p.ok === false && p.status === 'fingerprint_mismatch') {
    return { ok: false, status: 'fingerprint_mismatch', message: typeof p.message === 'string' ? p.message : 'Fingerprint diverge do registro cadastrado.' };
  }

  if (p.ok === false && p.status === 'subscription_inactive') {
    return {
      ok: false,
      status: 'subscription_inactive',
      subscriptionStatus: typeof p.subscription_status === 'string' ? p.subscription_status : undefined,
      message: typeof p.message === 'string' ? p.message : 'Assinatura inativa ou suspensa.'
    };
  }

  if (p.ok === false && (p.status === 'not_found' || p.status === 'invalid_device_id' || p.status === 'invalid_fingerprint' || p.status === 'inconsistent_state')) {
    return { ok: false, status: p.status, message: typeof p.message === 'string' ? p.message : undefined };
  }

  return { ok: false, status: 'SERVER_ERROR', message: typeof p.message === 'string' ? p.message : 'Status desconhecido retornado pela verificação.' };
}
