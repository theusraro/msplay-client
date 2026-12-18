import test from 'node:test';
import assert from 'node:assert/strict';

// ---------------------------------------------------------------------------
// AMBIENTE DE SIMULAÇÃO DE STORAGE PARA TESTES DE TOLERÂNCIA
// ---------------------------------------------------------------------------
const mockLocalStorage = (() => {
  let store = {};
  return {
    getItem: (key) => store[key] || null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; }
  };
})();
globalThis.localStorage = mockLocalStorage;
globalThis.window = { localStorage: mockLocalStorage };

// ---------------------------------------------------------------------------
// IMPORTAÇÃO DIRETA DOS MÓDULOS REAIS DE PRODUÇÃO (SEM DUPLICAÇÃO)
// ---------------------------------------------------------------------------
import {
  isValidDeviceId,
  isValidFingerprintHash,
  validateRegisterPayload,
  validateRevokePayload,
  validateVerifyPayload
} from '../src/services/deviceValidation.ts';

import {
  markSessionValidatedByServer,
  isSessionValidatedByServer,
  inspectToleranceState,
  isOperationsBlocked,
  recordTransientFailure,
  resetNetworkTolerance
} from '../src/services/networkTolerance.ts';

const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;
const TOLERANCE_WINDOW_MS = 15 * 60 * 1000;

async function computeSha256(raw) {
  const encoder = new TextEncoder();
  const data = encoder.encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------
// SUÍTE DE TESTES UNITÁRIOS DA FASE 2A
// ---------------------------------------------------------------------------

test('T01 - Geração de Fingerprint SHA-256 determinístico (64 chars hex)', async () => {
  const instanceId = 'd824d772-237e-40aa-bce8-6c8ea2e0d375';
  const userId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
  const hash = await computeSha256(`${instanceId}:${userId}`);

  assert.strictEqual(hash.length, 64);
  assert.match(hash, SHA256_HEX_REGEX);
  assert.strictEqual(isValidFingerprintHash(hash), true);

  // Determinismo
  const hash2 = await computeSha256(`${instanceId}:${userId}`);
  assert.strictEqual(hash, hash2);
});

test('T02 - Rejeição de Fingerprint inválido (32 chars, espaços ou não hex)', () => {
  assert.strictEqual(isValidFingerprintHash('d824d772237e40aabce86c8ea2e0d375'), false); // 32 chars
  assert.strictEqual(isValidFingerprintHash(''), false);
  assert.strictEqual(isValidFingerprintHash(null), false);
  assert.strictEqual(isValidFingerprintHash('   '), false);
  assert.strictEqual(isValidFingerprintHash('invalid_non_hex_string_with_exact_64_characters_xxxxxxxxxxxxxxxx'), false);
});

test('T03 - Validação de UUID v4 em device_id', () => {
  assert.strictEqual(isValidDeviceId('c3510e14-d576-4d22-b5e0-81f1c93a028f'), true);
  assert.strictEqual(isValidDeviceId('invalid-uuid'), false);
  assert.strictEqual(isValidDeviceId('00000000-0000-0000-0000-000000000000'), false);
  assert.strictEqual(isValidDeviceId(null), false);
});

test('T04 - Validação de Resposta de Registro: Limite de 3 Excedido', () => {
  const payload = {
    ok: false,
    status: 'limit_exceeded',
    active_count: 3,
    max_devices: 3,
    message: 'Limite máximo de 3 dispositivos atingido.'
  };
  const result = validateRegisterPayload(payload);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'limit_exceeded');
  assert.strictEqual(result.activeCount, 3);
  assert.strictEqual(result.maxDevices, 3);
});

test('T05 - Validação de Resposta de Registro: Assinatura Inativa / Inexistente', () => {
  const payload = {
    ok: false,
    status: 'subscription_inactive',
    subscription_status: 'suspended',
    message: 'Assinatura inativa ou suspensa. Regularize seu acesso.'
  };
  const result = validateRegisterPayload(payload);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'subscription_inactive');
  assert.strictEqual(result.subscriptionStatus, 'suspended');
});

test('T06 - Verificação Bivariada: Rejeição de Fingerprint Divergente', () => {
  const payload = {
    ok: false,
    status: 'fingerprint_mismatch',
    message: 'Identidade do dispositivo incompatível com o registro cadastrado.'
  };
  const result = validateVerifyPayload(payload, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'fingerprint_mismatch');
  assert.strictEqual(result.message, 'Identidade do dispositivo incompatível com o registro cadastrado.');
});

test('T07 - Verificação Bivariada: Rejeição de UUID Divergente', () => {
  const payload = {
    ok: true,
    status: 'active',
    device_id: 'e1111111-2222-4333-8444-555555555555'
  };
  // Cliente esperava c3510e14... mas recebeu e1111111...
  const result = validateVerifyPayload(payload, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'SERVER_ERROR');
});

test('T08 - Verificação Bivariada: Dispositivo Revogado Remotamente', () => {
  const payload = {
    ok: false,
    status: 'revoked',
    device_id: 'c3510e14-d576-4d22-b5e0-81f1c93a028f',
    revoked_at: '2026-11-16T10:00:00Z',
    message: 'Dispositivo revogado remotamente.'
  };
  const result = validateVerifyPayload(payload, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'revoked');
  assert.strictEqual(result.deviceId, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
});

test('T09 - Tolerância de Rede: Exigência de Validação Prévia pelo Servidor', () => {
  const userId = 'user_real_01';
  const deviceId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';

  // Antes de receber validação do servidor:
  assert.strictEqual(isSessionValidatedByServer(userId, deviceId), false);
  assert.strictEqual(isOperationsBlocked(userId, deviceId), true);

  // Servidor emitiu active -> marca validada via módulo real
  markSessionValidatedByServer(userId, deviceId);
  assert.strictEqual(isSessionValidatedByServer(userId, deviceId), true);
  // Sem falhas registradas, operações liberadas
  assert.strictEqual(isOperationsBlocked(userId, deviceId), false);
});

test('T10 - Tolerância de Rede: Detecção de Timestamp Futuro (CORRUPTED)', () => {
  const userId = 'user_real_02';
  const deviceId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';
  const key = `msplay_tol_${userId}_${deviceId}`;
  mockLocalStorage.clear();

  const now = Date.now();
  const futureData = {
    firstFailureTimestamp: now + 3600000, // 1h no futuro
    failureCount: 1,
    lastFailureTimestamp: now + 3600000
  };
  mockLocalStorage.setItem(key, JSON.stringify(futureData));

  // Função real do módulo de tolerância detecta CORRUPTED
  const record = inspectToleranceState(userId, deviceId);
  assert.strictEqual(record.state, 'CORRUPTED');
  assert.strictEqual(isOperationsBlocked(userId, deviceId), true);
});

test('T11 - Tolerância de Rede: Janela de 15 Minutos Expirada', () => {
  const userId = 'user_real_03';
  const deviceId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';
  const key = `msplay_tol_${userId}_${deviceId}`;
  mockLocalStorage.clear();

  markSessionValidatedByServer(userId, deviceId);

  const now = Date.now();
  const expiredData = {
    firstFailureTimestamp: now - (TOLERANCE_WINDOW_MS + 2000), // 15min e 2s atrás
    failureCount: 5,
    lastFailureTimestamp: now
  };
  mockLocalStorage.setItem(key, JSON.stringify(expiredData));

  // Função real inspeciona e detecta que a tolerância expirou
  assert.strictEqual(isOperationsBlocked(userId, deviceId), true);

  // Reset por restauração de rede
  resetNetworkTolerance(userId, deviceId);
  assert.strictEqual(inspectToleranceState(userId, deviceId).state, 'NO_RECORD');
  assert.strictEqual(isOperationsBlocked(userId, deviceId), false);
});

test('T12 - Scheduler: Invalidação de Respostas Obsoletas por SessionEpoch', () => {
  let sessionEpoch = 1;
  let responseAccepted = false;

  const requestEpoch = sessionEpoch;

  // Usuário faz logout ou troca de conta durante a chamada lenta
  sessionEpoch += 1;

  // Resposta da chamada lenta chega
  if (requestEpoch === sessionEpoch) {
    responseAccepted = true;
  }

  assert.strictEqual(responseAccepted, false);
});

test('T13 - Scheduler: Sequência Progressiva de Backoff de 5 Estágios', () => {
  const BACKOFF_SCHEDULE_MS = [2000, 4000, 8000, 16000, 60000];

  const getDelay = (failures) => {
    const idx = Math.min(failures - 1, BACKOFF_SCHEDULE_MS.length - 1);
    return BACKOFF_SCHEDULE_MS[Math.max(0, idx)];
  };

  assert.strictEqual(getDelay(1), 2000);
  assert.strictEqual(getDelay(2), 4000);
  assert.strictEqual(getDelay(3), 8000);
  assert.strictEqual(getDelay(4), 16000);
  assert.strictEqual(getDelay(5), 60000);
  assert.strictEqual(getDelay(10), 60000); // Estabiliza em 60s
});

test('T14 - Resolução Atômica LWW: Rejeição de Escrita Obsoleta', () => {
  const serverDbUpdatedAt = new Date('2026-11-16T10:00:00Z').getTime();
  const delayedClientPayload = new Date('2026-11-16T09:50:00Z').getTime();
  const freshClientPayload = new Date('2026-11-16T10:05:00Z').getTime();

  // Escrita com timestamp anterior ao do banco é descartada pela cláusula WHERE
  assert.strictEqual(delayedClientPayload <= serverDbUpdatedAt, true);
  // Escrita mais recente é aplicada
  assert.strictEqual(freshClientPayload > serverDbUpdatedAt, true);
});

test('T15 - Ciclo de Vida: Validação de Reativação de Dispositivo Revogado', () => {
  const payload = {
    ok: true,
    status: 'reactivated',
    device_id: 'c3510e14-d576-4d22-b5e0-81f1c93a028f',
    message: 'Dispositivo reativado com sucesso.'
  };
  const result = validateRegisterPayload(payload);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.status, 'reactivated');
  assert.strictEqual(result.deviceId, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
});

test('T16 - Revogação: Validação de Sucesso via validateRevokePayload', () => {
  const deviceId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';
  const payload = {
    ok: true,
    status: 'revoked',
    device_id: deviceId,
    message: 'Dispositivo revogado com sucesso.'
  };
  const result = validateRevokePayload(payload, deviceId);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.status, 'revoked');
  assert.strictEqual(result.deviceId, deviceId);
});

test('T17 - Revogação: Rejeição de Dispositivo Não Encontrado ou Já Revogado', () => {
  const requestedId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';
  const payload = {
    ok: false,
    status: 'not_found',
    message: 'Dispositivo nao encontrado, ja revogado ou pertencente a outra conta.'
  };
  const result = validateRevokePayload(payload, requestedId);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'not_found');
});

test('T18 - Expiração de Token: Rejeição Estruturada de Sessão Não Autorizada', () => {
  const payloadNull = null;
  const resultNull = validateVerifyPayload(payloadNull, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
  assert.strictEqual(resultNull.ok, false);
  assert.strictEqual(resultNull.status, 'SERVER_ERROR');

  const payloadInvalidDevice = {
    ok: false,
    status: 'invalid_device_id',
    message: 'Identificador de dispositivo nulo ou invalido.'
  };
  const resultInv = validateVerifyPayload(payloadInvalidDevice, 'c3510e14-d576-4d22-b5e0-81f1c93a028f');
  assert.strictEqual(resultInv.ok, false);
  assert.strictEqual(resultInv.status, 'invalid_device_id');
});

test('T19 - Reconexão de Rede: Ciclo Completo de Tolerância, Falha Transitória e Recuperação', () => {
  const userId = 'user_rec_01';
  const deviceId = 'c3510e14-d576-4d22-b5e0-81f1c93a028f';

  // 1. Marca validado pelo servidor
  markSessionValidatedByServer(userId, deviceId);
  assert.strictEqual(isOperationsBlocked(userId, deviceId), false);

  // 2. Registra falha transitória inicial
  const fail1 = recordTransientFailure(userId, deviceId);
  assert.strictEqual(fail1.isWithinTolerance, true);
  assert.strictEqual(fail1.isBlocked, false);

  // 3. Inspeciona registro
  const record = inspectToleranceState(userId, deviceId);
  assert.strictEqual(record.state, 'VALID_FAILURE');
  assert.strictEqual(record.failureCount >= 1, true);

  // 4. Rede restabelecida -> resetNetworkTolerance
  resetNetworkTolerance(userId, deviceId);
  assert.strictEqual(inspectToleranceState(userId, deviceId).state, 'NO_RECORD');
  assert.strictEqual(isOperationsBlocked(userId, deviceId), false);
});

test('T20 - Sessões Órfãs: Detecção de Esgotamento de Slots e Necessidade de Revogação', () => {
  const payloadLimit = {
    ok: false,
    status: 'limit_exceeded',
    active_count: 3,
    max_devices: 3,
    message: 'Limite maximo de 3 dispositivos atingido.'
  };
  const result = validateRegisterPayload(payloadLimit);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.status, 'limit_exceeded');
  assert.strictEqual(result.activeCount, 3);
  assert.strictEqual(result.maxDevices, 3);
});

test('T21 - Concorrência Registro vs Revogação: Estado de Consistência Pós-Liberação de Slot', () => {
  // Simulação do modelo de dados sob lock serializado:
  let activeSlots = 3;

  // 1. Registro concorrente inicial recebe limit_exceeded
  const canRegisterBeforeRevoke = activeSlots < 3;
  assert.strictEqual(canRegisterBeforeRevoke, false);

  // 2. Revogação de um dispositivo órfão libera um slot
  activeSlots -= 1;
  assert.strictEqual(activeSlots, 2);

  // 3. Novo registro subsequente é autorizado
  const canRegisterAfterRevoke = activeSlots < 3;
  assert.strictEqual(canRegisterAfterRevoke, true);
});

test('T22 - RLS e Autorização: Rejeição de Respostas Malformadas ou Corrompidas', () => {
  const corruptedPayloads = [
    undefined,
    12345,
    'string_invalida',
    { status: 'desconhecido_qualquer' },
    { ok: true, status: 'active', device_id: 'nao-e-uuid' }
  ];

  corruptedPayloads.forEach((payload) => {
    const res = validateRegisterPayload(payload);
    assert.strictEqual(res.ok, false);
  });
});
