import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

// ============================================================================
// Modelo comportamental fiel às RPCs da Migration 0004 (SELECT ... FOR UPDATE,
// COALESCE(v_attempts, 0), reset de pin_locked_until expirado, isolamento user_id)
// ============================================================================
class PinRpcStateMachine {
  constructor() {
    this.rows = new Map();
    this.rowLocks = new Map();
    this.nowMs = 1_700_000_000_000;
  }

  seedProfile({ id, userId, pin = null, failedAttempts = 0, lockedUntil = null }) {
    this.rows.set(id, {
      id,
      user_id: userId,
      pin_hash: pin ? `bf8:${pin}` : null,
      pin_failed_attempts: failedAttempts,
      pin_locked_until: lockedUntil,
    });
  }

  advanceMinutes(minutes) {
    this.nowMs += minutes * 60_000;
  }

  async _withRowLock(profileId, fn) {
    const prev = this.rowLocks.get(profileId) || Promise.resolve();
    let release;
    const current = new Promise((res) => { release = res; });
    this.rowLocks.set(profileId, prev.then(() => current));
    await prev;
    try {
      // Simula latência de hash/IO mantendo exclusão mútua do SELECT ... FOR UPDATE
      await new Promise((r) => setTimeout(r, 2));
      return fn();
    } finally {
      release();
    }
  }

  _resetIfExpired(row) {
    if (row.pin_locked_until !== null) {
      if (row.pin_locked_until > this.nowMs) {
        return { locked: true, locked_until: row.pin_locked_until };
      }
      row.pin_failed_attempts = 0;
      row.pin_locked_until = null;
    }
    return { locked: false };
  }

  async setProfilePin(authUid, profileId, newPin, oldPin = null) {
    if (!authUid) throw new Error('28000');
    return this._withRowLock(profileId, () => {
      const row = this.rows.get(profileId);
      if (!row || row.user_id !== authUid) {
        return { ok: false, status: 'not_found' };
      }

      row.pin_failed_attempts = row.pin_failed_attempts ?? 0;
      const lockState = this._resetIfExpired(row);
      if (lockState.locked) {
        return { ok: false, status: 'locked', locked_until: lockState.locked_until };
      }

      const cleanPin = (newPin || '').trim();
      if (!/^[0-9]{4}$/.test(cleanPin)) {
        return { ok: false, status: 'invalid_format' };
      }

      if (row.pin_hash !== null) {
        if (oldPin === null || `bf8:${oldPin}` !== row.pin_hash) {
          row.pin_failed_attempts += 1;
          if (row.pin_failed_attempts >= 5) {
            row.pin_locked_until = this.nowMs + 15 * 60_000;
            return { ok: false, status: 'locked' };
          }
          return {
            ok: false,
            status: 'invalid_old_pin',
            remaining_attempts: 5 - row.pin_failed_attempts,
          };
        }
      }

      row.pin_hash = `bf8:${cleanPin}`;
      row.pin_failed_attempts = 0;
      row.pin_locked_until = null;
      return { ok: true, status: 'pin_set' };
    });
  }

  async verifyProfilePin(authUid, profileId, pin) {
    if (!authUid) throw new Error('28000');
    return this._withRowLock(profileId, () => {
      const row = this.rows.get(profileId);
      if (!row || row.user_id !== authUid) {
        return { ok: false, status: 'not_found' };
      }

      row.pin_failed_attempts = row.pin_failed_attempts ?? 0;
      const lockState = this._resetIfExpired(row);
      if (lockState.locked) {
        return { ok: false, status: 'locked', locked_until: lockState.locked_until };
      }

      if (row.pin_hash === null) {
        return { ok: true, status: 'no_pin' };
      }

      if (pin === null || `bf8:${pin}` !== row.pin_hash) {
        row.pin_failed_attempts += 1;
        if (row.pin_failed_attempts >= 5) {
          row.pin_locked_until = this.nowMs + 15 * 60_000;
          return { ok: false, status: 'locked' };
        }
        return {
          ok: false,
          status: 'invalid_pin',
          remaining_attempts: 5 - row.pin_failed_attempts,
        };
      }

      row.pin_failed_attempts = 0;
      row.pin_locked_until = null;
      return { ok: true, status: 'verified' };
    });
  }
}

// ----------------------------------------------------------------------------
// CONTRATOS ESTÁTICOS DA MIGRATION 0004, ADMIN-API E HOMOLOGAÇÃO 4.1
// ----------------------------------------------------------------------------

test('TR01 - Migration 0004 qualifica extensions.*, usa FOR UPDATE, COALESCE e reset de expiracao', () => {
  const sqlPath = path.join(root, 'supabase', 'migrations', '0004_fix_pin_pgcrypto_search_path.sql');
  const sql = fs.readFileSync(sqlPath, 'utf8');

  assert.match(sql, /extensions\.crypt\(/);
  assert.match(sql, /extensions\.gen_salt\('bf'::text,\s*8\)/);
  assert.doesNotMatch(sql, /public\.gen_salt\(/);
  assert.doesNotMatch(sql, /public\.crypt\(/);

  // SELECT ... FOR UPDATE nas duas funções
  const forUpdateMatches = sql.match(/for update;/gi) || [];
  assert.strictEqual(forUpdateMatches.length, 2);

  // COALESCE em v_attempts nas duas funções
  const coalesceMatches = sql.match(/v_attempts\s*:=\s*coalesce\(v_attempts,\s*0\);/gi) || [];
  assert.strictEqual(coalesceMatches.length, 2);

  // Reset de pin_failed_attempts e pin_locked_until (2 expirações + 1 PIN correto em verify_profile_pin)
  const resetBlocks = sql.match(/set pin_failed_attempts = 0,\s*\r?\n\s*pin_locked_until = null\s*\r?\n\s*where id = p_profile_id\s*\r?\n\s*and user_id = v_user_id;/gi) || [];
  assert.strictEqual(resetBlocks.length, 3);
  const localResetVars = sql.match(/v_attempts := 0;\s*\r?\n\s*v_locked_until := null;/gi) || [];
  assert.strictEqual(localResetVars.length, 2);

  // Segurança preservada
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path\s*=\s*''/i);
  assert.match(sql, /interval '15 minutes'/i);
  assert.match(sql, /v_attempts\s*>=\s*5/);
  assert.match(sql, /revoke all on function public\.set_profile_pin\(uuid, text, text\) from public, anon;/i);
  assert.match(sql, /grant execute on function public\.set_profile_pin\(uuid, text, text\) to authenticated;/i);
  assert.match(sql, /revoke all on function public\.verify_profile_pin\(uuid, text\) from public, anon;/i);
  assert.match(sql, /grant execute on function public\.verify_profile_pin\(uuid, text\) to authenticated;/i);
  assert.doesNotMatch(sql, /drop\s+.*\s+cascade/i);
  assert.doesNotMatch(sql, /create\s+policy|alter\s+policy|drop\s+policy/i);
  assert.doesNotMatch(sql, /create\s+extension|create\s+schema/i);
});

test('TR02 - Edge Function admin-api preserva autorizacao estrita e diagnostico seguro', () => {
  const fnPath = path.join(root, 'supabase', 'functions', 'admin-api', 'index.ts');
  const code = fs.readFileSync(fnPath, 'utf8');

  assert.match(code, /SUPABASE_SECRET_KEY/);
  assert.match(code, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(code, /classifyProfileLookupError/);
  assert.match(code, /PROFILE_ROLE_COLUMN_MISSING/);
  assert.match(code, /PROFILES_TABLE_MISSING/);
  assert.match(code, /SERVICE_OR_SECRET_KEY_INVALID/);
  assert.match(code, /SERVICE_ROLE_PERMISSION_DENIED/);
  assert.match(code, /if \(profile\?\.role !== "admin"\)[\s\S]*return json\(\{ error: "Forbidden" \}, 403\)/);
  assert.match(code, /if \(selfProfile\?\.role !== "admin"\)[\s\S]*return json\(\{ error: "Forbidden" \}, 403\)/);
  assert.doesNotMatch(code, /update\(\{\s*role:\s*["']admin["']/);
  assert.doesNotMatch(code, /req\.headers\.get\(["']apikey["']\)/);
});

test('TR03 - Suite 4.1 nao usa UUID inventado para isolamento entre contas e interrompe sem 2o usuario', () => {
  const suitePath = path.join(root, 'test', 'phase4_1_homologation.mjs');
  const code = fs.readFileSync(suitePath, 'utf8');

  assert.doesNotMatch(code, /const foreignUserId = randomUUID\(\)/);
  assert.match(code, /TEST_SECOND_USER_EMAIL/);
  assert.match(code, /TEST_SECOND_USER_PASSWORD/);
  assert.match(code, /Leitura cruzada bloqueada entre contas reais/);
  assert.match(code, /Escrita cruzada \(INSERT\/DELETE\) bloqueada por RLS entre contas reais/);
  assert.match(code, /RPCs isoladas entre contas reais/);
  assert.match(code, /Tentativas simultâneas de PIN serializadas por FOR UPDATE/);
  assert.match(code, /interrupt\(\s*'ETAPA 6',\s*'Isolamento real entre duas contas preexistentes'/);
});

// ----------------------------------------------------------------------------
// TESTES COMPORTAMENTAIS DO CICLO DE VIDA DO PIN (MIGRATION 0004)
// ----------------------------------------------------------------------------

test('TR04 - PIN correto e incorreto com COALESCE quando pin_failed_attempts iniciar nulo', async () => {
  const db = new PinRpcStateMachine();
  db.seedProfile({ id: 'prof-1', userId: 'user-a', pin: null, failedAttempts: null });

  const setRes = await db.setProfilePin('user-a', 'prof-1', '1234');
  assert.strictEqual(setRes.status, 'pin_set');

  const wrongRes = await db.verifyProfilePin('user-a', 'prof-1', '9999');
  assert.strictEqual(wrongRes.ok, false);
  assert.strictEqual(wrongRes.status, 'invalid_pin');
  assert.strictEqual(wrongRes.remaining_attempts, 4);

  const okRes = await db.verifyProfilePin('user-a', 'prof-1', '1234');
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(okRes.status, 'verified');
  assert.strictEqual(db.rows.get('prof-1').pin_failed_attempts, 0);
});

test('TR05 - Bloqueio na quinta tentativa e persistencia do bloqueio durante 15 minutos', async () => {
  const db = new PinRpcStateMachine();
  db.seedProfile({ id: 'prof-1', userId: 'user-a', pin: '1234' });

  for (let i = 1; i <= 4; i++) {
    const r = await db.verifyProfilePin('user-a', 'prof-1', '0000');
    assert.strictEqual(r.status, 'invalid_pin');
    assert.strictEqual(r.remaining_attempts, 5 - i);
  }

  const r5 = await db.verifyProfilePin('user-a', 'prof-1', '0000');
  assert.strictEqual(r5.ok, false);
  assert.strictEqual(r5.status, 'locked');

  // Avança 14 minutos: bloqueio deve persistir tanto para verify quanto para set_profile_pin mesmo com PIN correto
  db.advanceMinutes(14);
  const duringVerify = await db.verifyProfilePin('user-a', 'prof-1', '1234');
  const duringSet = await db.setProfilePin('user-a', 'prof-1', '5678', '1234');
  assert.strictEqual(duringVerify.status, 'locked');
  assert.strictEqual(duringSet.status, 'locked');
});

test('TR06 - Liberacao apos 15 minutos e contador reiniciado apos expiracao', async () => {
  const db = new PinRpcStateMachine();
  db.seedProfile({ id: 'prof-1', userId: 'user-a', pin: '1234' });

  // Dispara bloqueio na 5ª tentativa
  for (let i = 0; i < 5; i++) {
    await db.verifyProfilePin('user-a', 'prof-1', '0000');
  }
  assert.strictEqual(db.rows.get('prof-1').pin_failed_attempts, 5);
  assert.ok(db.rows.get('prof-1').pin_locked_until > db.nowMs);

  // Avança 15 minutos exatos -> bloqueio expirado deve zerar contador ANTES de validar
  db.advanceMinutes(15);

  // 1ª tentativa incorreta após expiração NÃO pode re-bloquear imediatamente (deve ter 4 restantes)
  const wrongAfterExpiry = await db.verifyProfilePin('user-a', 'prof-1', '9999');
  assert.strictEqual(wrongAfterExpiry.status, 'invalid_pin');
  assert.strictEqual(wrongAfterExpiry.remaining_attempts, 4);
  assert.strictEqual(db.rows.get('prof-1').pin_failed_attempts, 1);
  assert.strictEqual(db.rows.get('prof-1').pin_locked_until, null);

  // PIN correto após expiração deve validar e zerar contador
  const okAfterExpiry = await db.verifyProfilePin('user-a', 'prof-1', '1234');
  assert.strictEqual(okAfterExpiry.ok, true);
  assert.strictEqual(okAfterExpiry.status, 'verified');
  assert.strictEqual(db.rows.get('prof-1').pin_failed_attempts, 0);

  // Também testa expiração em set_profile_pin (old_pin incorreto após expirar não bloqueia na 1ª)
  for (let i = 0; i < 5; i++) {
    await db.setProfilePin('user-a', 'prof-1', '5678', '0000');
  }
  db.advanceMinutes(16);
  const wrongSetAfterExpiry = await db.setProfilePin('user-a', 'prof-1', '5678', '9999');
  assert.strictEqual(wrongSetAfterExpiry.status, 'invalid_old_pin');
  assert.strictEqual(wrongSetAfterExpiry.remaining_attempts, 4);
});

test('TR07 - Tentativas simultaneas serializadas por FOR UPDATE sem perda de incremento', async () => {
  const db = new PinRpcStateMachine();
  db.seedProfile({ id: 'prof-1', userId: 'user-a', pin: '1234' });

  const results = await Promise.all(
    Array.from({ length: 6 }, () => db.verifyProfilePin('user-a', 'prof-1', '0000'))
  );

  const invalidOnes = results.filter((r) => r.status === 'invalid_pin').map((r) => r.remaining_attempts).sort((a, b) => a - b);
  const lockedOnes = results.filter((r) => r.status === 'locked');

  assert.deepStrictEqual(invalidOnes, [1, 2, 3, 4]);
  assert.strictEqual(lockedOnes.length, 2); // 5ª dispara locked e 6ª já encontra locked
  assert.strictEqual(db.rows.get('prof-1').pin_failed_attempts, 5);
});

test('TR08 - Isolamento entre usuarios nas RPCs de PIN', async () => {
  const db = new PinRpcStateMachine();
  db.seedProfile({ id: 'prof-a', userId: 'user-a', pin: '1234' });
  db.seedProfile({ id: 'prof-b', userId: 'user-b', pin: '5678' });

  const crossVerify = await db.verifyProfilePin('user-b', 'prof-a', '1234');
  const crossSet = await db.setProfilePin('user-b', 'prof-a', '9999', null);

  assert.strictEqual(crossVerify.status, 'not_found');
  assert.strictEqual(crossSet.status, 'not_found');
  // Contador e hash do Usuário A permanecem intactos
  assert.strictEqual(db.rows.get('prof-a').pin_failed_attempts, 0);
  assert.strictEqual(db.rows.get('prof-a').pin_hash, 'bf8:1234');
});
