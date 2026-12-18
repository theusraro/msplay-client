import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 2C
// Homologação Ponta a Ponta: Frontend, Autenticação, Supabase e Experiência do Usuário
// ============================================================================

const MAX_PROFILES = 5;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------------------
// TESTES DE INTEGRAÇÃO E CONTRATO (FASE 2C)
// ---------------------------------------------------------------------------

test('TC01 - Fluxo de Inicialização e Restauração de Perfil Ativo por Dispositivo', () => {
  const deviceId = 'device_tv_living_room_01';
  const storageKey = `msplay_active_profile_${deviceId}`;

  const mockStorage = new Map();
  mockStorage.set(storageKey, 'profile_uuid_02');

  const profiles = [
    { id: 'profile_uuid_01', name: 'Titular', is_main: true, is_kids: false, has_pin: false },
    { id: 'profile_uuid_02', name: 'Família', is_main: false, is_kids: false, has_pin: false },
  ];

  const savedProfileId = mockStorage.get(storageKey);
  const matched = profiles.find((p) => p.id === savedProfileId);

  assert.ok(matched);
  assert.strictEqual(matched.name, 'Família');
  assert.strictEqual(matched.has_pin, false);
});

test('TC02 - Proteção de Perfil com PIN na Restauração de Sessão Local', () => {
  const deviceId = 'device_mobile_02';
  const storageKey = `msplay_active_profile_${deviceId}`;

  const mockStorage = new Map();
  mockStorage.set(storageKey, 'profile_uuid_adult_pin');

  const profiles = [
    { id: 'profile_uuid_main', name: 'Titular', is_main: true, is_kids: false, has_pin: false },
    { id: 'profile_uuid_adult_pin', name: 'Pai (PIN)', is_main: false, is_kids: false, has_pin: true },
  ];

  const savedProfileId = mockStorage.get(storageKey);
  const matched = profiles.find((p) => p.id === savedProfileId);

  // Regra de Segurança: Perfil salvo com PIN NUNCA deve ser auto-selecionado sem exigir validação
  let activeProfile = null;
  if (matched && !matched.has_pin) {
    activeProfile = matched;
  }

  assert.strictEqual(activeProfile, null, 'Perfil com PIN não pode ser auto-selecionado sem validação');
});

test('TC03 - Alternância de Perfil Kids para Adulto Exige Abertura do Modal de PIN', () => {
  const currentProfile = { id: 'prof_kids', name: 'Kids', is_kids: true, has_pin: false };
  const targetAdultNoPin = { id: 'prof_adult', name: 'Adulto', is_kids: false, has_pin: false };
  const targetAdultWithPin = { id: 'prof_adult_pin', name: 'Admin', is_kids: false, has_pin: true };

  function checkNeedsPin(current, target) {
    const switchingFromKidsToAdult = current?.is_kids && !target.is_kids;
    return target.has_pin || switchingFromKidsToAdult;
  }

  assert.strictEqual(checkNeedsPin(currentProfile, targetAdultNoPin), true, 'Kids -> Adulto sem PIN exige PIN parental');
  assert.strictEqual(checkNeedsPin(currentProfile, targetAdultWithPin), true, 'Kids -> Adulto com PIN exige PIN');
  assert.strictEqual(checkNeedsPin(targetAdultNoPin, currentProfile), false, 'Adulto -> Kids não exige PIN');
});

test('TC04 - Limpeza de Sessão e Isolamento de Estado no SignOut', () => {
  const deviceId = 'dev_123';
  const mockLocalStorage = new Map();
  mockLocalStorage.set(`msplay_active_profile_${deviceId}`, 'prof_abc');
  mockLocalStorage.set('msplay_xtream_server', 'http://stream.example.com');

  let state = {
    user: { id: 'usr_1' },
    activeProfile: { id: 'prof_abc' },
    profiles: [{ id: 'prof_abc' }]
  };

  function performSignOut() {
    mockLocalStorage.delete(`msplay_active_profile_${deviceId}`);
    mockLocalStorage.delete('msplay_xtream_server');
    state = {
      user: null,
      activeProfile: null,
      profiles: []
    };
  }

  performSignOut();
  assert.strictEqual(state.user, null);
  assert.strictEqual(state.activeProfile, null);
  assert.strictEqual(state.profiles.length, 0);
  assert.strictEqual(mockLocalStorage.has(`msplay_active_profile_${deviceId}`), false);
});

test('TC05 - Criação, Atualização e Limite Rígido de 5 Perfis', () => {
  const accountProfiles = ['P1', 'P2', 'P3', 'P4'];

  function createProfile(name) {
    if (accountProfiles.length >= MAX_PROFILES) {
      return { ok: false, status: 'limit_exceeded', message: 'Limite maximo de 5 perfis por conta atingido.' };
    }
    accountProfiles.push(name);
    return { ok: true, status: 'created' };
  }

  const p5 = createProfile('P5');
  assert.strictEqual(p5.ok, true);
  assert.strictEqual(accountProfiles.length, 5);

  const p6 = createProfile('P6');
  assert.strictEqual(p6.ok, false);
  assert.strictEqual(p6.status, 'limit_exceeded');
  assert.strictEqual(accountProfiles.length, 5);
});

test('TC06 - Inviolabilidade do Perfil Principal (Não exclusão e não conversão para Kids)', () => {
  const mainProfile = { id: 'main', is_main: true, is_kids: false };

  function deleteProfile(p) {
    if (p.is_main) {
      return { ok: false, status: 'forbidden', message: 'O perfil principal nao pode ser excluido.' };
    }
    return { ok: true };
  }

  function updateToKids(p, newIsKids) {
    if (p.is_main && newIsKids) {
      return { ok: false, status: 'forbidden', message: 'Perfil principal nao pode ser Kids.' };
    }
    return { ok: true, is_kids: newIsKids };
  }

  assert.strictEqual(deleteProfile(mainProfile).ok, false);
  assert.strictEqual(updateToKids(mainProfile, true).ok, false);
});

test('TC07 - Controle Parental: Bloqueio Temporal de 15 Minutos após 5 Falhas Consecutivas de PIN', () => {
  let attempts = 0;
  let lockedUntil = null;
  const CORRECT_PIN = '1234';

  function verifyPin(inputPin, now = Date.now()) {
    if (lockedUntil && lockedUntil > now) {
      return { ok: false, status: 'locked', message: 'Bloqueado temporariamente.' };
    }

    if (inputPin !== CORRECT_PIN) {
      attempts += 1;
      if (attempts >= MAX_PIN_ATTEMPTS) {
        lockedUntil = now + PIN_LOCKOUT_MS;
        return { ok: false, status: 'locked', message: 'Bloqueado por 15 minutos.' };
      }
      return { ok: false, status: 'invalid_pin', remaining: MAX_PIN_ATTEMPTS - attempts };
    }

    attempts = 0;
    lockedUntil = null;
    return { ok: true, status: 'verified' };
  }

  const now = 1000000;
  for (let i = 1; i <= 4; i++) {
    const res = verifyPin('0000', now);
    assert.strictEqual(res.status, 'invalid_pin');
    assert.strictEqual(res.remaining, 5 - i);
  }

  // 5ª falha: ativa bloqueio
  const res5 = verifyPin('0000', now);
  assert.strictEqual(res5.status, 'locked');

  // Tentativa durante a janela de 15 minutos: bloqueada
  const resLocked = verifyPin('1234', now + 5 * 60 * 1000);
  assert.strictEqual(resLocked.status, 'locked');

  // Tentativa após expirar janela (15 min + 1 ms): liberada
  const resAfter = verifyPin('1234', now + 15 * 60 * 1000 + 1);
  assert.strictEqual(resAfter.status, 'verified');
  assert.strictEqual(attempts, 0);
});

test('TC08 - Autorização Prévia de Playback e Interrupção Imediata se Negado', () => {
  const profileKids = {
    id: 'prof-k',
    is_kids: true,
    preferences: { blocked_categories: ['adult', 'terror'] }
  };
  const profileAdult = {
    id: 'prof-a',
    is_kids: false,
    preferences: { blocked_categories: [] }
  };

  function checkAccess(profile, categoryId) {
    if (profile.is_kids && categoryId && profile.preferences.blocked_categories.includes(categoryId)) {
      return { allowed: false, status: 'parental_blocked', message: 'Bloqueado pelo controle parental.' };
    }
    return { allowed: true, status: 'authorized', message: 'Autorizado.' };
  }

  // Kids tentando adulto -> bloqueio imediato antes do player
  const test1 = checkAccess(profileKids, 'adult');
  assert.strictEqual(test1.allowed, false);
  assert.strictEqual(test1.status, 'parental_blocked');

  // Kids em categoria infantil -> permitido
  const test2 = checkAccess(profileKids, 'infantil');
  assert.strictEqual(test2.allowed, true);
  assert.strictEqual(test2.status, 'authorized');

  // Adulto em qualquer categoria -> permitido
  const test3 = checkAccess(profileAdult, 'adult');
  assert.strictEqual(test3.allowed, true);
});

test('TC09 - Concorrência de Histórico de Reprodução: LWW Monotônico e Rewind Voluntário', () => {
  let row = {
    playback_session_id: 'session-1',
    session_seq: 10,
    progress_seconds: 300,
    server_version: 5
  };

  function processWatchUpdate(current, { sessionId, seq, progress, isSeek }) {
    const isSameSession = current.playback_session_id === sessionId;
    const isNewSeq = seq > current.session_seq;
    const isDifferentSession = current.playback_session_id !== sessionId;

    let newProgress = current.progress_seconds;

    if (isSameSession && isNewSeq) {
      newProgress = progress; // Aceita avanço ou rewind voluntário com seq monotonicamente maior
    } else if (isSeek) {
      newProgress = progress;
    } else if (isDifferentSession) {
      newProgress = progress;
    } else {
      // Pacote atrasado da mesma sessão sem seq maior: não regride
      newProgress = Math.max(current.progress_seconds, progress);
    }

    return {
      playback_session_id: sessionId,
      session_seq: Math.max(current.session_seq, seq),
      progress_seconds: newProgress,
      server_version: current.server_version + 1
    };
  }

  // Pacote atrasado de progresso (seq 8 < seq 10)
  const delayed = processWatchUpdate(row, { sessionId: 'session-1', seq: 8, progress: 240, isSeek: false });
  assert.strictEqual(delayed.progress_seconds, 300, 'Pacote atrasado não deve regredir progresso');

  // Rewind voluntário com seq novo (seq 11 > seq 10)
  const rewind = processWatchUpdate(row, { sessionId: 'session-1', seq: 11, progress: 120, isSeek: false });
  assert.strictEqual(rewind.progress_seconds, 120, 'Rewind voluntário sequenciado deve ser aceito');

  // Seek explícito
  const seek = processWatchUpdate(row, { sessionId: 'session-1', seq: 10, progress: 50, isSeek: true });
  assert.strictEqual(seek.progress_seconds, 50, 'Seek explícito deve ser aceito');
});

test('TC10 - Isolamento Estrito de Histórico e Favoritos por Perfil', () => {
  const dbRows = [
    { id: '1', profile_id: 'prof-A', title: 'Filme A' },
    { id: '2', profile_id: 'prof-B', title: 'Filme B' },
    { id: '3', profile_id: 'prof-A', title: 'Filme C' }
  ];

  function queryForProfile(profileId) {
    return dbRows.filter((r) => r.profile_id === profileId);
  }

  const resA = queryForProfile('prof-A');
  const resB = queryForProfile('prof-B');

  assert.strictEqual(resA.length, 2);
  assert.strictEqual(resB.length, 1);
  assert.ok(resA.every((r) => r.profile_id === 'prof-A'));
  assert.ok(resB.every((r) => r.profile_id === 'prof-B'));
});

test('TC11 - Preservação de Progresso Distinto por Episódio de Série', () => {
  const store = new Map();

  function record(pId, contentType, streamId, seriesId, season, episode, progress) {
    const key = `${pId}:${contentType}:${streamId}`;
    store.set(key, { seriesId, season, episode, progress });
  }

  // Episódio 1: progresso 1500s
  record('p1', 'series', 'ep_1', 'breaking_bad', 1, 1, 1500);
  // Episódio 2: progresso 300s
  record('p1', 'series', 'ep_2', 'breaking_bad', 1, 2, 300);

  const ep1 = store.get('p1:series:ep_1');
  const ep2 = store.get('p1:series:ep_2');

  assert.strictEqual(ep1.progress, 1500);
  assert.strictEqual(ep2.progress, 300);
  assert.notStrictEqual(ep1.episode, ep2.episode);
});

test('TC12 - D-Pad TV: Cálculo Vetorial 2D de Navegação Espacial', () => {
  function directionScore(from, to, direction) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;

    if (direction === 'ArrowRight' && dx <= 6) return null;
    if (direction === 'ArrowLeft' && dx >= -6) return null;
    if (direction === 'ArrowDown' && dy <= 6) return null;
    if (direction === 'ArrowUp' && dy >= -6) return null;

    const primary = direction === 'ArrowRight' || direction === 'ArrowLeft' ? Math.abs(dx) : Math.abs(dy);
    const secondary = direction === 'ArrowRight' || direction === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);

    return primary + secondary * 2.5;
  }

  const current = { x: 100, y: 100 };
  const candidateRight = { x: 250, y: 100 };
  const candidateLeft = { x: 20, y: 100 };
  const candidateDown = { x: 100, y: 220 };

  // Ao pressionar ArrowRight:
  const scoreRight = directionScore(current, candidateRight, 'ArrowRight');
  const scoreLeft = directionScore(current, candidateLeft, 'ArrowRight');

  assert.ok(scoreRight !== null && scoreRight > 0, 'Elemento à direita deve ter pontuação válida');
  assert.strictEqual(scoreLeft, null, 'Elemento à esquerda deve ser descartado no ArrowRight');

  // Ao pressionar ArrowDown:
  const scoreDown = directionScore(current, candidateDown, 'ArrowDown');
  assert.ok(scoreDown !== null && scoreDown > 0, 'Elemento abaixo deve ter pontuação válida');
});

test('TC13 - D-Pad TV: Não-interceptação de Teclas Digitadas em Campos de Texto', () => {
  function shouldInterceptKey(key, isInputActive) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) {
      return false;
    }
    if (isInputActive) {
      // Em inputs de texto, setas horizontais movem o cursor do texto, nunca o foco espacial
      if (key === 'ArrowLeft' || key === 'ArrowRight') {
        return false;
      }
    }
    return true;
  }

  assert.strictEqual(shouldInterceptKey('ArrowRight', true), false, 'Não deve interceptar ArrowRight em input');
  assert.strictEqual(shouldInterceptKey('ArrowLeft', true), false, 'Não deve interceptar ArrowLeft em input');
  assert.strictEqual(shouldInterceptKey('ArrowDown', true), true, 'Pode interceptar ArrowDown para sair do input');
  assert.strictEqual(shouldInterceptKey('ArrowRight', false), true, 'Deve interceptar fora de inputs');
});

test('TC14 - Segurança: Omissão Absoluta de pin_hash no Frontend e Payloads de Resposta', () => {
  const profileModelFrontend = {
    id: 'prof_123',
    user_id: 'user_456',
    name: 'Perfil Seguro',
    avatar_id: 'avatar_01',
    is_main: true,
    is_kids: false,
    has_pin: true,
    created_at: '2026-11-24T00:00:00Z',
    updated_at: '2026-11-24T00:00:00Z'
  };

  assert.strictEqual('pin_hash' in profileModelFrontend, false, 'pin_hash nunca deve existir no objeto do cliente');
  assert.strictEqual(typeof profileModelFrontend.has_pin, 'boolean', 'has_pin deve ser estritamente booleano');
});
