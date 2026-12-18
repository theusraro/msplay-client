export type DevicePlatform = 'android_phone' | 'android_tv' | 'web' | 'other';

export interface DeviceSession {
  id: string;
  userId: string;
  deviceFingerprintHash: string;
  deviceName: string | null;
  platform: DevicePlatform;
  lastSeenAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export type StorageIntegrityState = 'NO_RECORD' | 'VALID_FAILURE' | 'CORRUPTED';

export interface NetworkToleranceRecord {
  state: StorageIntegrityState;
  firstFailureTimestamp: number;
  failureCount: number;
  lastFailureTimestamp: number;
}

// Resposta normalizada da RPC register_device_session
export type RegisterRpcResult =
  | { ok: true; status: 'registered' | 'active' | 'reactivated'; deviceId: string; message?: string }
  | { ok: false; status: 'limit_exceeded'; activeCount: number; maxDevices: number; message?: string }
  | { ok: false; status: 'subscription_inactive'; subscriptionStatus?: string; message: string }
  | { ok: false; status: 'invalid_fingerprint'; message?: string }
  | { ok: false; status: 'SERVER_ERROR' | 'UNEXPECTED_ERROR'; message: string };

// Resposta normalizada da RPC revoke_device_session
export type RevokeRpcResult =
  | { ok: true; status: 'revoked'; deviceId: string; message?: string }
  | { ok: false; status: 'not_found' | 'invalid_device_id'; message?: string }
  | { ok: false; status: 'SERVER_ERROR' | 'UNEXPECTED_ERROR'; message: string };

// Resposta normalizada da RPC verify_device_session (bivariada)
export type VerifyRpcResult =
  | { ok: true; status: 'active'; deviceId: string; message?: string }
  | { ok: false; status: 'revoked'; deviceId: string; revokedAt?: string; message?: string }
  | { ok: false; status: 'fingerprint_mismatch'; message: string }
  | { ok: false; status: 'not_found'; message?: string }
  | { ok: false; status: 'subscription_inactive'; subscriptionStatus?: string; message: string }
  | { ok: false; status: 'invalid_fingerprint' | 'invalid_device_id'; message?: string }
  | { ok: false; status: 'inconsistent_state'; message?: string }
  | { ok: false; status: 'AUTH_FAILED' | 'NETWORK_ERROR' | 'SERVER_ERROR' | 'UNEXPECTED_ERROR'; message: string };
