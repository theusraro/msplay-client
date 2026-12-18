import type { NetworkToleranceRecord } from '../types/device';

const TOLERANCE_WINDOW_MS = 15 * 60 * 1000;

// Memória volátil de fallback caso o localStorage esteja desabilitado/bloqueado
const inMemoryFallback = new Map<string, NetworkToleranceRecord>();

// Conjunto de sessões que foram confirmadas ativas pelo servidor Supabase durante o ciclo do app
const validatedSessions = new Set<string>();

function getToleranceKey(userId: string, deviceId: string): string {
  return `msplay_tol_${userId}_${deviceId}`;
}

export function markSessionValidatedByServer(userId: string, deviceId: string): void {
  validatedSessions.add(getToleranceKey(userId, deviceId));
}

export function isSessionValidatedByServer(userId: string, deviceId: string): boolean {
  return validatedSessions.has(getToleranceKey(userId, deviceId));
}

export function inspectToleranceState(userId: string, deviceId: string): NetworkToleranceRecord {
  const key = getToleranceKey(userId, deviceId);
  const now = Date.now();

  try {
    const raw = typeof window !== 'undefined' && window.localStorage ? localStorage.getItem(key) : null;
    let parsed: unknown = null;

    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        return { state: 'CORRUPTED', firstFailureTimestamp: 0, failureCount: 0, lastFailureTimestamp: now };
      }
    } else {
      parsed = inMemoryFallback.get(key) || null;
    }

    if (!parsed) {
      return { state: 'NO_RECORD', firstFailureTimestamp: 0, failureCount: 0, lastFailureTimestamp: 0 };
    }

    if (typeof parsed !== 'object' || parsed === null) {
      return { state: 'CORRUPTED', firstFailureTimestamp: 0, failureCount: 0, lastFailureTimestamp: now };
    }

    const r = parsed as Record<string, unknown>;
    const firstTs = typeof r.firstFailureTimestamp === 'number' ? r.firstFailureTimestamp : NaN;
    const count = typeof r.failureCount === 'number' ? r.failureCount : NaN;
    const lastTs = typeof r.lastFailureTimestamp === 'number' ? r.lastFailureTimestamp : NaN;

    // Detecta corrupção: timestamp no futuro, timestamp <= 0 ou contagem inválida
    if (
      !Number.isFinite(firstTs) ||
      !Number.isFinite(count) ||
      !Number.isFinite(lastTs) ||
      firstTs <= 0 ||
      firstTs > now ||
      lastTs < firstTs ||
      lastTs > now ||
      !Number.isInteger(count) ||
      count < 1
    ) {
      return { state: 'CORRUPTED', firstFailureTimestamp: 0, failureCount: 0, lastFailureTimestamp: now };
    }

    return { state: 'VALID_FAILURE', firstFailureTimestamp: firstTs, failureCount: count, lastFailureTimestamp: lastTs };
  } catch {
    return inMemoryFallback.get(key) || { state: 'NO_RECORD', firstFailureTimestamp: 0, failureCount: 0, lastFailureTimestamp: 0 };
  }
}

export function recordTransientFailure(
  userId: string,
  deviceId: string
): { isWithinTolerance: boolean; isBlocked: boolean; elapsedMs: number } {
  const key = getToleranceKey(userId, deviceId);
  const now = Date.now();
  const current = inspectToleranceState(userId, deviceId);

  // Registro corrompido: PERMANECE BLOQUEADO e nunca reinicia janela nova
  if (current.state === 'CORRUPTED') {
    return { isWithinTolerance: false, isBlocked: true, elapsedMs: TOLERANCE_WINDOW_MS + 1 };
  }

  // Se a sessão nunca foi validada pelo servidor anteriormente, não autoriza tolerância offline
  if (!isSessionValidatedByServer(userId, deviceId)) {
    return { isWithinTolerance: false, isBlocked: true, elapsedMs: TOLERANCE_WINDOW_MS + 1 };
  }

  let updated: NetworkToleranceRecord;

  if (current.state === 'NO_RECORD') {
    updated = { state: 'VALID_FAILURE', firstFailureTimestamp: now, failureCount: 1, lastFailureTimestamp: now };
  } else {
    updated = {
      state: 'VALID_FAILURE',
      firstFailureTimestamp: current.firstFailureTimestamp,
      failureCount: current.failureCount + 1,
      lastFailureTimestamp: now
    };
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(key, JSON.stringify(updated));
    }
  } catch {
    // Storage restritivo/indisponível
  }
  inMemoryFallback.set(key, updated);

  const elapsed = now - updated.firstFailureTimestamp;
  const isWithin = elapsed <= TOLERANCE_WINDOW_MS;

  return {
    isWithinTolerance: isWithin,
    isBlocked: !isWithin,
    elapsedMs: elapsed
  };
}

export function resetNetworkTolerance(userId: string, deviceId: string): void {
  const key = getToleranceKey(userId, deviceId);
  markSessionValidatedByServer(userId, deviceId);

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(key);
    }
  } catch {
    // Silencioso
  }
  inMemoryFallback.delete(key);
}

export function isOperationsBlocked(userId: string, deviceId: string): boolean {
  // Se a sessão nunca foi validada pelo servidor nesta execução, novas operações protegidas são bloqueadas
  if (!isSessionValidatedByServer(userId, deviceId)) {
    return true;
  }

  const info = inspectToleranceState(userId, deviceId);
  if (info.state === 'CORRUPTED') return true;
  if (info.state === 'NO_RECORD') return false;
  return (Date.now() - info.firstFailureTimestamp) > TOLERANCE_WINDOW_MS;
}
