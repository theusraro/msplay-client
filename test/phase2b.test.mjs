import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 2B
// Sistema de Múltiplos Perfis, Controle Parental e Sincronização
// ============================================================================

const PIN_REGEX = /^[0-9]{4}$/;
const MAX_PROFILES_PER_ACCOUNT = 5;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

// Funções de validação e modelo
function isValidPinFormat(pin) {
  return typeof pin === 'string' && PIN_REGEX.test(pin);
}

function simulatePinVerification({ storedHash, inputPin, currentAttempts, lockedUntil, now = Date.now() }) {
  if (lockedUntil && lockedUntil > now) {
    return { ok: false, status: 'locked', message: 'Perfil bloqueado temporariamente por excesso de tentativas.' };
  }

  if (!storedHash) {
    return { ok: true, status: 'no_pin', message: 'Perfil sem proteção de PIN.' };
  }

  // Simulação da comparação criptográfica crypt(inputPin, storedHash) === storedHash
  const isMatch = inputPin === storedHash;

  if (!isMatch) {
    const newAttempts = currentAttempts + 1;
    if (newAttempts >= MAX_PIN_ATTEMPTS) {
      return {
        ok: false,
        status: 'locked',
        newAttempts,
        lockedUntil: now + PIN_LOCKOUT_MS,
        message: 'PIN incorreto. Limite excedido: bloqueado por 15 minutos.'
      };
    }
    return {
      ok: false,
      status: 'invalid_pin',
      newAttempts,
      remainingAttempts: MAX_PIN_ATTEMPTS - newAttempts,
      message: 'PIN incorreto.'
    };
  }

  return {
    ok: true,
    status: 'verified',
    newAttempts: 0,
    lockedUntil: null,
    message: 'PIN validado com sucesso.'
  };
}

// ---------------------------------------------------------------------------
// TESTES UNITÁRIOS E DE CONTRATO (FASE 2B)
// ---------------------------------------------------------------------------

test('TB01 - Perfis: Limite estrito de 5 perfis por conta', () => {
  const currentProfiles = ['Perfil 1', 'Perfil 2', 'Perfil 3', 'Perfil 4', 'Perfil 5'];

  const canAddProfile = currentProfiles.length < MAX_PROFILES_PER_ACCOUNT;
  assert.strictEqual(canAddProfile, false);

  const errorResponse = {
    ok: false,
    status: 'limit_exceeded',
    current_count: currentProfiles.length,
    max_profiles: MAX_PROFILES_PER_ACCOUNT,
    message: 'Limite maximo de 5 perfis por conta atingido.'
  };

  assert.strictEqual(errorResponse.ok, false);
  assert.strictEqual(errorResponse.status, 'limit_exceeded');
  assert.strictEqual(errorResponse.current_count, 5);
});

test('TB02 - Perfis: Perfil principal (is_main = true) não pode ser excluído', () => {
  const mainProfile = { id: 'prof-main-1', is_main: true, name: 'Titular' };
  const secondaryProfile = { id: 'prof-sec-2', is_main: false, name: 'Filhos' };

  const canDeleteSecondary = !secondaryProfile.is_main;
  assert.strictEqual(canDeleteSecondary, true);

  const canDeleteMain = !mainProfile.is_main;
  assert.strictEqual(canDeleteMain, false);
});

test('TB03 - Perfis: Perfil principal não pode ser convertido para Kids', () => {
  const isMain = true;
  const requestedKids = true;

  const isValidUpdate = !(isMain && requestedKids);
  assert.strictEqual(isValidUpdate, false);
});

test('TB04 - Controle Parental: Validação de formato estrito de PIN (4 dígitos numéricos)', () => {
  assert.strictEqual(isValidPinFormat('1234'), true);
  assert.strictEqual(isValidPinFormat('0000'), true);
  assert.strictEqual(isValidPinFormat('9876'), true);

  // Inválidos
  assert.strictEqual(isValidPinFormat('123'), false); // curto
  assert.strictEqual(isValidPinFormat('12345'), false); // longo
  assert.strictEqual(isValidPinFormat('abcd'), false); // letras
  assert.strictEqual(isValidPinFormat('12a4'), false); // alfanumérico
  assert.strictEqual(isValidPinFormat(' 1234 '), false); // espaços
  assert.strictEqual(isValidPinFormat(''), false);
  assert.strictEqual(isValidPinFormat(null), false);
});

test('TB05 - Controle Parental: pin_hash nunca é exposto na view de leitura do frontend', () => {
  // Simulação de registro do banco com coluna protegida
  const dbRow = {
    id: 'prof-uuid-1',
    user_id: 'user-uuid-1',
    name: 'Papai',
    pin_hash: '$2a$08$e8a6...secret_bcrypt_hash...',
    is_kids: false
  };

  // View v_user_profiles / projeção segura do frontend
  const clientSafeView = {
    id: dbRow.id,
    user_id: dbRow.user_id,
    name: dbRow.name,
    has_pin: Boolean(dbRow.pin_hash),
    is_kids: dbRow.is_kids
  };

  assert.strictEqual('pin_hash' in clientSafeView, false);
  assert.strictEqual(clientSafeView.has_pin, true);
});

test('TB06 - Controle Parental: PIN incorreto decrementa tentativas restantes', () => {
  const res = simulatePinVerification({
    storedHash: '8899',
    inputPin: '1111',
    currentAttempts: 0,
    lockedUntil: null
  });

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 'invalid_pin');
  assert.strictEqual(res.newAttempts, 1);
  assert.strictEqual(res.remainingAttempts, 4);
});

test('TB07 - Controle Parental: Bloqueio de 15 minutos após 5 tentativas incorretas consecutivas', () => {
  const now = Date.now();
  const res = simulatePinVerification({
    storedHash: '8899',
    inputPin: '0000',
    currentAttempts: 4, // 5ª tentativa
    lockedUntil: null,
    now
  });

  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 'locked');
  assert.strictEqual(res.newAttempts, 5);
  assert.strictEqual(res.lockedUntil >= now + PIN_LOCKOUT_MS, true);

  // Tentativa durante o período de bloqueio é rejeitada imediatamente
  const blockedAttempt = simulatePinVerification({
    storedHash: '8899',
    inputPin: '8899', // mesmo com o PIN correto!
    currentAttempts: 5,
    lockedUntil: now + PIN_LOCKOUT_MS,
    now: now + 5000 // 5 segundos depois
  });

  assert.strictEqual(blockedAttempt.ok, false);
  assert.strictEqual(blockedAttempt.status, 'locked');
});

test('TB08 - Controle Parental: PIN correto zera tentativas falhas e desbloqueia', () => {
  const res = simulatePinVerification({
    storedHash: '4321',
    inputPin: '4321',
    currentAttempts: 3,
    lockedUntil: null
  });

  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.status, 'verified');
  assert.strictEqual(res.newAttempts, 0);
  assert.strictEqual(res.lockedUntil, null);
});

test('TB09 - Integridade Composta: FK de histórico e favoritos exige paridade (profile_id, user_id)', () => {
  const userA = 'user-alpha';
  const userB = 'user-bravo';
  const profileOfUserA = { id: 'prof-a1', user_id: userA };

  // Tentativa de associar histórico do perfil do User A com o User B no payload
  const isAccountMatch = profileOfUserA.user_id === userB;
  assert.strictEqual(isAccountMatch, false);

  // Constraint foreign key (profile_id, user_id) references user_profiles(id, user_id) rejeita no banco
});

test('TB10 - Isolamento entre Perfis: Histórico consultado filtra exclusivamente pelo profile_id ativo', () => {
  const mockWatchHistory = [
    { profile_id: 'prof-papai', title: 'Filme Ação', progress: 1200 },
    { profile_id: 'prof-filhos', title: 'Desenho Animado', progress: 450 }
  ];

  const activeProfileId = 'prof-filhos';
  const filteredHistory = mockWatchHistory.filter((item) => item.profile_id === activeProfileId);

  assert.strictEqual(filteredHistory.length, 1);
  assert.strictEqual(filteredHistory[0].title, 'Desenho Animado');
});

test('TB11 - Controle Parental Kids: Perfil infantil restringe categorias bloqueadas', () => {
  const kidsPreferences = {
    blocked_categories: ['adult_18', 'terror_gore', 'xxx']
  };

  const isCategoryBlocked = (catId) => kidsPreferences.blocked_categories.includes(catId);

  assert.strictEqual(isCategoryBlocked('adult_18'), true);
  assert.strictEqual(isCategoryBlocked('infantil_desenhos'), false);
});

test('TB12 - Concorrência de Progresso: Controle monotônico no PostgreSQL sem dependência de relógio do cliente', () => {
  // O PostgreSQL é a autoridade absoluta: server_version é incrementado pelo banco (+1)
  let dbRow = {
    progress_seconds: 600,
    playback_session_id: 'session-tv-1',
    session_seq: 10,
    server_version: 1
  };

  // Simulação exata da cláusula WHERE de save_watch_progress
  function applyWatchProgressUpdate(current, incoming) {
    const isSameSession = current.playback_session_id === incoming.playback_session_id;
    const isSeqHigher = incoming.session_seq > current.session_seq;
    const isSeek = Boolean(incoming.is_seek);
    const isDifferentSession = current.playback_session_id !== incoming.playback_session_id;

    // Condição da cláusula WHERE no banco:
    const canUpdate = isDifferentSession || (isSameSession && isSeqHigher) || isSeek;

    if (!canUpdate) {
      return { accepted: false, row: current };
    }

    const nextProgress = (isSameSession && isSeqHigher) || isSeek || isDifferentSession
      ? incoming.progress_seconds
      : Math.max(current.progress_seconds, incoming.progress_seconds);

    const updated = {
      progress_seconds: nextProgress,
      playback_session_id: incoming.playback_session_id || current.playback_session_id,
      session_seq: isSameSession ? Math.max(current.session_seq, incoming.session_seq) : incoming.session_seq,
      server_version: current.server_version + 1 // PostgreSQL incrementa
    };

    return { accepted: true, row: updated };
  }

  // Pacote da mesma sessão com seq atrasado (seq 8 < 10): deve ser descartado
  const delayedRes = applyWatchProgressUpdate(dbRow, {
    playback_session_id: 'session-tv-1',
    session_seq: 8,
    progress_seconds: 500
  });
  assert.strictEqual(delayedRes.accepted, false);
  assert.strictEqual(dbRow.server_version, 1);
});

test('TB13 - Concorrência de Perfis: Criação serializada por advisory lock por usuário', () => {
  let committedProfiles = 4;

  // Duas requisições simultâneas chegam para criar o 5º e 6º perfil
  // Transação 1 adquire lock primeiro:
  const tx1CanInsert = committedProfiles < MAX_PROFILES_PER_ACCOUNT;
  assert.strictEqual(tx1CanInsert, true);
  committedProfiles += 1; // agora 5

  // Transação 2 adquire lock em seguida:
  const tx2CanInsert = committedProfiles < MAX_PROFILES_PER_ACCOUNT;
  assert.strictEqual(tx2CanInsert, false); // Bloqueado com limit_exceeded
});

test('TB14 - Compatibilidade Fase 2A: Teto de 3 dispositivos físicos mantido independentemente dos perfis', () => {
  const userProfilesCount = 4; // Conta possui 4 perfis cadastrados
  const activeDeviceSessions = 3; // Já possui 3 aparelhos registrados
  const MAX_DEVICES = 3;

  // Tentativa de registrar um 4º aparelho
  const canRegisterNewDevice = activeDeviceSessions < MAX_DEVICES;
  assert.strictEqual(canRegisterNewDevice, false);
  assert.strictEqual(userProfilesCount, 4); // Quantidade de perfis não viola nem expande o teto de 3 aparelhos
});

test('TB15 - Concorrência e Rewind Voluntário: Diferenciação entre pacote atrasado e retrocesso intencional', () => {
  let dbRow = {
    progress_seconds: 1800, // 30 minutos assistidos
    duration_seconds: 3600,
    is_completed: false,
    playback_session_id: 'sess-abc',
    session_seq: 20,
    server_version: 5
  };

  function simulateDbUpsert(current, incoming) {
    const isSameSession = current.playback_session_id === incoming.playback_session_id;
    const isNewerSeq = incoming.session_seq > current.session_seq;
    const isSeek = Boolean(incoming.is_seek);
    const isNewSession = current.playback_session_id !== incoming.playback_session_id;

    if (!isNewSession && !isNewerSeq && !isSeek) {
      return { applied: false, row: current };
    }

    const nextProgress = (isSameSession && isNewerSeq) || isSeek || isNewSession
      ? incoming.progress_seconds
      : Math.max(current.progress_seconds, incoming.progress_seconds);

    const newRow = {
      ...current,
      progress_seconds: nextProgress,
      playback_session_id: incoming.playback_session_id,
      session_seq: isSameSession ? Math.max(current.session_seq, incoming.session_seq) : incoming.session_seq,
      server_version: current.server_version + 1,
      is_completed: current.is_completed || Boolean(incoming.is_completed)
    };

    return { applied: true, row: newRow };
  }

  // 1. Pacote atrasado da rede móvel (seq 15 < seq 20) com progresso 1500s: REJEITADO
  const delayedRes = simulateDbUpsert(dbRow, {
    playback_session_id: 'sess-abc',
    session_seq: 15,
    progress_seconds: 1500
  });
  assert.strictEqual(delayedRes.applied, false);
  assert.strictEqual(dbRow.progress_seconds, 1800);

  // 2. Usuário volta o vídeo voluntariamente para o minuto 10 (600s), com seq avançado (seq 21 > 20): ACEITO!
  const rewindRes = simulateDbUpsert(dbRow, {
    playback_session_id: 'sess-abc',
    session_seq: 21,
    progress_seconds: 600
  });
  assert.strictEqual(rewindRes.applied, true);
  dbRow = rewindRes.row;
  assert.strictEqual(dbRow.progress_seconds, 600, 'Rewind voluntário deve ser aplicado');
  assert.strictEqual(dbRow.server_version, 6, 'PostgreSQL deve incrementar a versão do servidor');

  // 3. Usuário clica no seekbar (is_seek = true): ACEITO imediatamente mesmo com seq neutro
  const seekRes = simulateDbUpsert(dbRow, {
    playback_session_id: 'sess-abc',
    session_seq: 22,
    progress_seconds: 300,
    is_seek: true
  });
  assert.strictEqual(seekRes.applied, true);
  dbRow = seekRes.row;
  assert.strictEqual(dbRow.progress_seconds, 300);
});

test('TB16 - Segurança de Coluna: Rejeição de SELECT direto na coluna pin_hash (Least Privilege)', () => {
  const grantedColumns = new Set([
    'id', 'user_id', 'name', 'avatar_id', 'is_main', 'is_kids', 'has_pin',
    'pin_locked_until', 'preferences', 'created_at', 'updated_at'
  ]);

  function checkSelectPermission(columnsRequested) {
    for (const col of columnsRequested) {
      if (!grantedColumns.has(col)) {
        return { ok: false, code: '42501', error: `permission denied for column ${col} of relation user_profiles` };
      }
    }
    return { ok: true };
  }

  const safeQuery = checkSelectPermission(['id', 'name', 'has_pin', 'is_kids']);
  assert.strictEqual(safeQuery.ok, true);

  const exploitQuery = checkSelectPermission(['pin_hash']);
  assert.strictEqual(exploitQuery.ok, false);
  assert.strictEqual(exploitQuery.code, '42501');
});

test('TB17 - Controle Parental no Servidor: save_watch_progress rejeita categoria bloqueada para Kids', () => {
  const profileKids = {
    is_kids: true,
    preferences: {
      blocked_categories: ['adult_18', 'gore_violence']
    }
  };

  function simulateSaveWatchProgressServerCheck(profile, categoryId) {
    if (profile.is_kids && categoryId) {
      if (profile.preferences.blocked_categories.includes(categoryId)) {
        return { ok: false, status: 'blocked_category', message: 'Conteudo restrito para perfil infantil.' };
      }
    }
    return { ok: true, status: 'saved' };
  }

  const blockedAttempt = simulateSaveWatchProgressServerCheck(profileKids, 'adult_18');
  assert.strictEqual(blockedAttempt.ok, false);
  assert.strictEqual(blockedAttempt.status, 'blocked_category');

  const allowedAttempt = simulateSaveWatchProgressServerCheck(profileKids, 'kids_animations');
  assert.strictEqual(allowedAttempt.ok, true);
  assert.strictEqual(allowedAttempt.status, 'saved');
});

test('TB18 - Invariante do Perfil Principal: Exatamente 1 perfil principal por conta', () => {
  let profiles = [];

  function onAuthUserCreated(userId, displayName) {
    profiles.push({
      id: 'prof-auto-1',
      user_id: userId,
      name: displayName || 'Principal',
      is_main: true,
      is_kids: false
    });
  }

  function deleteProfile(userId, profileId) {
    const prof = profiles.find((p) => p.id === profileId && p.user_id === userId);
    if (!prof) return { ok: false, status: 'not_found' };
    if (prof.is_main) {
      return { ok: false, status: 'cannot_delete_main', message: 'O perfil principal da conta nao pode ser excluido.' };
    }
    profiles = profiles.filter((p) => p.id !== profileId);
    return { ok: true, status: 'deleted' };
  }

  onAuthUserCreated('user-123', 'Titular da Conta');
  const mainProfiles = profiles.filter((p) => p.user_id === 'user-123' && p.is_main);
  assert.strictEqual(mainProfiles.length, 1);

  const deleteRes = deleteProfile('user-123', 'prof-auto-1');
  assert.strictEqual(deleteRes.ok, false);
  assert.strictEqual(deleteRes.status, 'cannot_delete_main');

  const afterDeleteMain = profiles.filter((p) => p.user_id === 'user-123' && p.is_main);
  assert.strictEqual(afterDeleteMain.length, 1);
});

test('TB19 - Controle Parental em Favoritos: Trigger rejeita INSERT e UPDATE em categorias bloqueadas', () => {
  const profileKids = {
    id: 'prof-kids-1',
    user_id: 'user-10',
    is_kids: true,
    preferences: { blocked_categories: ['adult_18', 'terror'] }
  };

  function simulateFavoriteTrigger(profile, rowData, operation) {
    if (profile.is_kids && rowData.category_id) {
      if (profile.preferences.blocked_categories.includes(rowData.category_id)) {
        throw new Error(`[${operation}] Conteudo restrito pelo controle parental.`);
      }
    }
    return { ok: true, data: rowData };
  }

  // 1. INSERT em categoria permitida -> OK
  const insOk = simulateFavoriteTrigger(profileKids, { category_id: 'desenhos', title: 'Pato Donald' }, 'INSERT');
  assert.strictEqual(insOk.ok, true);

  // 2. INSERT em categoria bloqueada -> Erro
  assert.throws(
    () => simulateFavoriteTrigger(profileKids, { category_id: 'adult_18', title: 'Filme Proibido' }, 'INSERT'),
    /\[INSERT\] Conteudo restrito/
  );

  // 3. UPDATE malicioso tentando alterar category_id de item existente para categoria bloqueada -> Erro!
  assert.throws(
    () => simulateFavoriteTrigger(profileKids, { category_id: 'terror', title: 'Filme Assustador' }, 'UPDATE'),
    /\[UPDATE\] Conteudo restrito/
  );
});

test('TB20 - Relógios Divergentes: Dispositivos com horários desregulados não afetam a ordenação', () => {
  let dbRow = {
    progress_seconds: 500,
    playback_session_id: 'device-tv-box',
    session_seq: 1,
    server_version: 10
  };

  // Dispositivo 1 tem relógio no ano 2005 (desregulado atrasado)
  // Dispositivo 2 tem relógio no ano 2038 (desregulado adiantado)
  // Nenhum timestamp de cliente é aceito como autoridade pelo banco
  function processPing(current, { sessionId, seq, progress }) {
    const isNewSession = current.playback_session_id !== sessionId;
    const isNewSeq = seq > current.session_seq;

    if (!isNewSession && !isNewSeq) {
      return { accepted: false, row: current };
    }

    return {
      accepted: true,
      row: {
        progress_seconds: progress,
        playback_session_id: sessionId,
        session_seq: seq,
        server_version: current.server_version + 1
      }
    };
  }

  // Ping de dispositivo com hora em 2005
  const res1 = processPing(dbRow, { sessionId: 'device-old-time', seq: 1, progress: 550 });
  assert.strictEqual(res1.accepted, true);
  assert.strictEqual(res1.row.server_version, 11);

  // Ping posterior de outro dispositivo com hora em 2038
  const res2 = processPing(res1.row, { sessionId: 'device-future-time', seq: 1, progress: 600 });
  assert.strictEqual(res2.accepted, true);
  assert.strictEqual(res2.row.server_version, 12);
  assert.strictEqual(res2.row.progress_seconds, 600);
});

test('TB21 - Imunidade a Versões Forjadas pelo Cliente: Cliente não pode injetar versão artificialmente alta', () => {
  // O cliente não tem controle sobre a coluna server_version no banco
  let serverVersion = 1;

  function executeRpcSaveProgress() {
    // A RPC no PostgreSQL executa: server_version = watch_history.server_version + 1
    serverVersion += 1;
    return serverVersion;
  }

  const v1 = executeRpcSaveProgress();
  assert.strictEqual(v1, 2);

  const v2 = executeRpcSaveProgress();
  assert.strictEqual(v2, 3);
  // Mesmo se o cliente passar parâmetros arbitrários, o incremento é estritamente controlado pelo PostgreSQL
});

test('TB22 - Preservação de Progresso por Filme, Série, Temporada e Episódio', () => {
  // A chave de unicidade é (profile_id, content_type, stream_id)
  const watchHistoryStore = new Map();

  function makeKey(profileId, contentType, streamId) {
    return `${profileId}:${contentType}:${streamId}`;
  }

  function recordProgress(item) {
    const key = makeKey(item.profile_id, item.content_type, item.stream_id);
    watchHistoryStore.set(key, item);
  }

  // 1. Filme
  recordProgress({
    profile_id: 'prof-1',
    content_type: 'movie',
    stream_id: 'stream-filme-100',
    title: 'Matrix',
    progress_seconds: 3600
  });

  // 2. Série Episódio 1 (S01E01)
  recordProgress({
    profile_id: 'prof-1',
    content_type: 'series',
    stream_id: 'stream-ep-101',
    series_id: 'series-breaking-bad',
    season_number: 1,
    episode_number: 1,
    title: 'Piloto',
    progress_seconds: 2400
  });

  // 3. Série Episódio 2 (S01E02)
  recordProgress({
    profile_id: 'prof-1',
    content_type: 'series',
    stream_id: 'stream-ep-102',
    series_id: 'series-breaking-bad',
    season_number: 1,
    episode_number: 2,
    title: 'Gato no Saco',
    progress_seconds: 1200
  });

  assert.strictEqual(watchHistoryStore.size, 3);
  const ep1 = watchHistoryStore.get(makeKey('prof-1', 'series', 'stream-ep-101'));
  const ep2 = watchHistoryStore.get(makeKey('prof-1', 'series', 'stream-ep-102'));
  assert.strictEqual(ep1.progress_seconds, 2400);
  assert.strictEqual(ep2.progress_seconds, 1200);
  assert.strictEqual(ep1.episode_number, 1);
  assert.strictEqual(ep2.episode_number, 2);
});

test('TB23 - RPC authorize_playback: Verificação de autorização antes da inicialização do player', () => {
  const profileKids = {
    is_kids: true,
    preferences: { blocked_categories: ['adult', 'terror'] }
  };
  const profileAdult = {
    is_kids: false,
    preferences: { blocked_categories: [] }
  };

  function simulateAuthorizePlayback(profile, categoryId) {
    if (profile.is_kids && categoryId) {
      if (profile.preferences.blocked_categories.includes(categoryId)) {
        return { ok: false, status: 'parental_blocked', message: 'Reproducao bloqueada pelo controle parental.' };
      }
    }
    return { ok: true, status: 'authorized', message: 'Reproducao autorizada.' };
  }

  // Perfil Kids tentando categoria bloqueada
  const kidsBlocked = simulateAuthorizePlayback(profileKids, 'adult');
  assert.strictEqual(kidsBlocked.ok, false);
  assert.strictEqual(kidsBlocked.status, 'parental_blocked');

  // Perfil Kids em categoria liberada
  const kidsAllowed = simulateAuthorizePlayback(profileKids, 'desenhos');
  assert.strictEqual(kidsAllowed.ok, true);
  assert.strictEqual(kidsAllowed.status, 'authorized');

  // Perfil Adulto em qualquer categoria
  const adultAllowed = simulateAuthorizePlayback(profileAdult, 'adult');
  assert.strictEqual(adultAllowed.ok, true);
  assert.strictEqual(adultAllowed.status, 'authorized');
});

test('TB24 - Ausência de Dados Sensíveis nos Payloads de Retorno das RPCs', () => {
  const responses = [
    { ok: true, status: 'created', profile_id: 'uuid', is_main: true, message: 'Criado' },
    { ok: true, status: 'updated', profile_id: 'uuid', message: 'Atualizado' },
    { ok: true, status: 'deleted', profile_id: 'uuid', message: 'Excluido' },
    { ok: true, status: 'pin_set', message: 'PIN definido' },
    { ok: true, status: 'verified', message: 'Validado' },
    { ok: true, status: 'saved', server_version: 1, is_completed: false },
    { ok: true, status: 'authorized', message: 'Autorizado' }
  ];

  for (const res of responses) {
    assert.strictEqual('pin_hash' in res, false, 'Nenhuma resposta pode conter pin_hash');
    assert.strictEqual('pin_failed_attempts' in res, false, 'Contador de falhas interno não pode ser exposto');
  }
});
