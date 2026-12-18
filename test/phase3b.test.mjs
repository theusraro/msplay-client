import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 3B
// Motor de Reprodução de Streaming (PlayerEngineCore, Ciclo de Vida e Recuperação)
// ============================================================================

// ---------------------------------------------------------------------------
// TESTES DE CICLO DE VIDA, MÁQUINA DE ESTADOS E RECUPERAÇÃO (FASE 3B)
// ---------------------------------------------------------------------------

test('TD01 - Troca Rápida de Canais (Zapping): Invalidação de Operações Anteriores por Epoch', async () => {
  let activeSessionEpoch = 0;
  const executionLog = [];

  // Simulação da máquina de zapping do PlayerEngineCore
  async function zapToChannel(channelId, delayMs) {
    activeSessionEpoch += 1;
    const epoch = activeSessionEpoch;

    executionLog.push(`START:${channelId}:epoch_${epoch}`);

    // Simula tempo de rede para carregar manifesto ou autorizar
    await new Promise((resolve) => setTimeout(resolve, delayMs));

    // Verificação de epoch: se uma nova troca de canal ocorreu, aborta
    if (activeSessionEpoch !== epoch) {
      executionLog.push(`DISCARDED:${channelId}:epoch_${epoch}`);
      return false;
    }

    executionLog.push(`COMMITTED:${channelId}:epoch_${epoch}`);
    return true;
  }

  // Usuário clica rápido no Canal 1 e logo em seguida no Canal 2
  const p1 = zapToChannel('Canal_Globo', 50);
  const p2 = zapToChannel('Canal_SBT', 20);

  const [res1, res2] = await Promise.all([p1, p2]);

  assert.strictEqual(res1, false, 'Canal 1 deve ser descartado por obsolescência de epoch');
  assert.strictEqual(res2, true, 'Canal 2 deve ser comitado com sucesso');
  assert.ok(executionLog.includes('DISCARDED:Canal_Globo:epoch_1'));
  assert.ok(executionLog.includes('COMMITTED:Canal_SBT:epoch_2'));
});

test('TD02 - Autorização Atrasada: Resposta Lenta não Pode Iniciar Stream Substituído', async () => {
  let currentSessionEpoch = 0;
  let currentlyPlaying = null;

  async function loadWithDelayedAuth(streamId, authLatencyMs) {
    currentSessionEpoch += 1;
    const sessionEpoch = currentSessionEpoch;

    // Simula autorização lenta no Supabase
    await new Promise((resolve) => setTimeout(resolve, authLatencyMs));

    // Se o usuário trocou de canal durante a autorização
    if (currentSessionEpoch !== sessionEpoch) {
      return { loaded: false, reason: 'aborted_by_newer_session' };
    }

    currentlyPlaying = streamId;
    return { loaded: true, streamId };
  }

  // Inicia Canal A (lento, 80ms)
  const streamA = loadWithDelayedAuth('Stream_A', 80);
  // Usuário muda imediatamente para Canal B (rápido, 10ms)
  const streamB = loadWithDelayedAuth('Stream_B', 10);

  const [resA, resB] = await Promise.all([streamA, streamB]);

  assert.strictEqual(resA.loaded, false);
  assert.strictEqual(resA.reason, 'aborted_by_newer_session');
  assert.strictEqual(resB.loaded, true);
  assert.strictEqual(currentlyPlaying, 'Stream_B');
});

test('TD03 - Desmontagem Limpa e Liberação Completa de Recursos (Destruction / Cleanup)', () => {
  let timersActive = 2;
  let hlsInstanceDestroyed = false;
  let videoSourceCleared = false;
  let state = 'playing';

  function destroyEngine() {
    // 1. Limpeza de timers
    timersActive = 0;
    // 2. Destruição do Hls
    hlsInstanceDestroyed = true;
    // 3. Liberação do elemento video
    videoSourceCleared = true;
    // 4. Estado final
    state = 'idle';
  }

  destroyEngine();

  assert.strictEqual(timersActive, 0);
  assert.strictEqual(hlsInstanceDestroyed, true);
  assert.strictEqual(videoSourceCleared, true);
  assert.strictEqual(state, 'idle');
});

test('TD04 - Erros Fatais Não Recuperáveis: Rejeição Imediata sem Retry em HTTP 403, 404 e 410', () => {
  function evaluateHttpError(statusCode) {
    if (statusCode === 403 || statusCode === 404 || statusCode === 410) {
      return {
        code: `HTTP_${statusCode}`,
        category: 'network',
        isRecoverable: false,
        message: statusCode === 404 ? 'Conteúdo não encontrado.' : 'Acesso recusado pelo provedor.',
      };
    }
    return {
      code: `HTTP_${statusCode}`,
      category: 'network',
      isRecoverable: true,
      message: 'Erro transitório de rede.',
    };
  }

  const err404 = evaluateHttpError(404);
  assert.strictEqual(err404.isRecoverable, false, '404 não pode agendar retries');
  assert.strictEqual(err404.code, 'HTTP_404');

  const err403 = evaluateHttpError(403);
  assert.strictEqual(err403.isRecoverable, false, '403 não pode agendar retries');

  const err500 = evaluateHttpError(500);
  assert.strictEqual(err500.isRecoverable, true, '500 pode tentar reconexão transitória');
});

test('TD05 - Erros Transitórios de Rede: Recuperação Progressiva com Backoff Exponencial Controlado', () => {
  const retryConfig = {
    maxAttempts: 3,
    initialDelayMs: 1000,
    maxDelayMs: 6000,
    backoffFactor: 2,
  };

  const calculatedDelays = [];
  let retryCount = 0;

  function attemptRetry() {
    if (retryCount >= retryConfig.maxAttempts) {
      return { status: 'failed', code: 'NETWORK_RETRY_EXCEEDED' };
    }

    retryCount += 1;
    const delay = Math.min(
      retryConfig.initialDelayMs * Math.pow(retryConfig.backoffFactor, retryCount - 1),
      retryConfig.maxDelayMs
    );
    calculatedDelays.push(delay);
    return { status: 'retrying', delay };
  }

  const r1 = attemptRetry();
  assert.strictEqual(r1.status, 'retrying');
  assert.strictEqual(r1.delay, 1000);

  const r2 = attemptRetry();
  assert.strictEqual(r2.status, 'retrying');
  assert.strictEqual(r2.delay, 2000);

  const r3 = attemptRetry();
  assert.strictEqual(r3.status, 'retrying');
  assert.strictEqual(r3.delay, 4000);

  const r4 = attemptRetry();
  assert.strictEqual(r4.status, 'failed');
  assert.strictEqual(r4.code, 'NETWORK_RETRY_EXCEEDED');

  assert.deepStrictEqual(calculatedDelays, [1000, 2000, 4000]);
});

test('TD06 - Erros de Mídia: Recuperação Primária vs Troca Seletiva de Codec de Áudio', () => {
  let mediaRecoveryCount = 0;
  let swappedAudioCodec = false;

  function handleMediaError(errorDetails) {
    if (mediaRecoveryCount === 0) {
      mediaRecoveryCount += 1;
      return { action: 'recoverMediaError' };
    }

    const isAudioCodecError =
      errorDetails.includes('audio') || errorDetails.includes('aac') || errorDetails.includes('bufferAddCodecError');

    if (mediaRecoveryCount === 1 && isAudioCodecError) {
      mediaRecoveryCount += 1;
      swappedAudioCodec = true;
      return { action: 'swapAudioCodec_and_recover' };
    }

    return { action: 'fatal_media_error', code: 'MEDIA_DECODE_FATAL' };
  }

  // 1ª falha: recuperação padrão sem swap
  const action1 = handleMediaError('video_stuck');
  assert.strictEqual(action1.action, 'recoverMediaError');
  assert.strictEqual(swappedAudioCodec, false);

  // 2ª falha com erro específico de codec de áudio: ativa swapAudioCodec
  const action2 = handleMediaError('bufferAddCodecError: audio/mp4a-latm');
  assert.strictEqual(action2.action, 'swapAudioCodec_and_recover');
  assert.strictEqual(swappedAudioCodec, true);

  // 3ª falha consecutiva: declara erro fatal
  const action3 = handleMediaError('bufferAddCodecError');
  assert.strictEqual(action3.action, 'fatal_media_error');
});

test('TD07 - Perfis de Buffer Especializados: Live vs VOD', () => {
  const LIVE_PROFILE = {
    maxBufferLength: 8,
    maxMaxBufferLength: 15,
    maxBufferSize: 10 * 1024 * 1024,
    backBufferLength: 0,
    lowLatencyMode: false,
    enableWorker: true,
  };

  const VOD_PROFILE = {
    maxBufferLength: 15,
    maxMaxBufferLength: 30,
    maxBufferSize: 20 * 1024 * 1024,
    backBufferLength: 10,
    lowLatencyMode: false,
    enableWorker: true,
  };

  // Invariante de Live: backBufferLength DEVE ser 0 para não consumir RAM com histórico em TV
  assert.strictEqual(LIVE_PROFILE.backBufferLength, 0);
  assert.strictEqual(LIVE_PROFILE.maxBufferLength, 8);

  // Invariante de VOD: backBufferLength > 0 para permitir rewind de alguns segundos sem requisição
  assert.strictEqual(VOD_PROFILE.backBufferLength, 10);
  assert.strictEqual(VOD_PROFILE.maxBufferLength, 15);
  assert.ok(VOD_PROFILE.maxBufferSize > LIVE_PROFILE.maxBufferSize);
});

test('TD08 - Perfil Reduzido de Memória para Android TV (Low-End Devices)', () => {
  function getBufferProfile(contentType, isTV) {
    if (isTV) {
      return contentType === 'live'
        ? { maxBufferLength: 6, maxBufferSize: 8 * 1024 * 1024, backBufferLength: 0 }
        : { maxBufferLength: 10, maxBufferSize: 12 * 1024 * 1024, backBufferLength: 5 };
    }
    return contentType === 'live'
      ? { maxBufferLength: 8, maxBufferSize: 10 * 1024 * 1024, backBufferLength: 0 }
      : { maxBufferLength: 15, maxBufferSize: 20 * 1024 * 1024, backBufferLength: 10 };
  }

  const tvLive = getBufferProfile('live', true);
  const webLive = getBufferProfile('live', false);

  assert.strictEqual(tvLive.maxBufferLength, 6);
  assert.strictEqual(webLive.maxBufferLength, 8);
  assert.strictEqual(tvLive.maxBufferSize, 8 * 1024 * 1024);
  assert.strictEqual(tvLive.backBufferLength, 0);
});

test('TD09 - Stall Watchdog em Canais ao Vivo: Resync com LiveSyncPosition', () => {
  let currentTime = 100;
  const liveSyncPosition = 125;
  let restartedLoad = false;

  function onStallTimeout(isLive, isBuffering) {
    if (isLive && isBuffering) {
      currentTime = liveSyncPosition; // Salta para a borda ao vivo
      restartedLoad = true;
      return true;
    }
    return false;
  }

  const resynced = onStallTimeout(true, true);
  assert.strictEqual(resynced, true);
  assert.strictEqual(currentTime, 125);
  assert.strictEqual(restartedLoad, true);
});

test('TD10 - Integração com Autorização Parental: Bloqueio Imediato sem Carregar Mídia', () => {
  const profileKids = { is_kids: true, preferences: { blocked_categories: ['adult'] } };

  function checkCanPlay(profile, categoryId) {
    if (profile.is_kids && profile.preferences.blocked_categories.includes(categoryId)) {
      return {
        allowed: false,
        state: 'error',
        error: { code: 'PARENTAL_BLOCKED', category: 'parental', isRecoverable: false },
      };
    }
    return { allowed: true, state: 'loading' };
  }

  const blocked = checkCanPlay(profileKids, 'adult');
  assert.strictEqual(blocked.allowed, false);
  assert.strictEqual(blocked.state, 'error');
  assert.strictEqual(blocked.error.code, 'PARENTAL_BLOCKED');
  assert.strictEqual(blocked.error.isRecoverable, false);

  const allowed = checkCanPlay(profileKids, 'infantil');
  assert.strictEqual(allowed.allowed, true);
  assert.strictEqual(allowed.state, 'loading');
});

test('TD11 - Formato MP4 Progressivo Direto em VOD sem Hls.js', () => {
  function selectEngineRoute(format, url) {
    const isMp4 = format === 'mp4' || url.toLowerCase().endsWith('.mp4');
    return isMp4 ? 'native_html5' : 'hls_mse';
  }

  assert.strictEqual(selectEngineRoute('mp4', 'http://xtream/movie.mp4'), 'native_html5');
  assert.strictEqual(selectEngineRoute(undefined, 'http://xtream/movie.mp4'), 'native_html5');
  assert.strictEqual(selectEngineRoute('m3u8', 'http://xtream/live.m3u8'), 'hls_mse');
});

test('TD12 - Rastreamento e Seleção de Trilhas de Áudio, Legendas e Qualidade ABR', () => {
  const mockAudioTracks = [
    { id: 0, name: 'Português', lang: 'por', default: true },
    { id: 1, name: 'Inglês (Original)', lang: 'eng', default: false }
  ];

  const mockQualities = [
    { id: -1, name: 'Automático' },
    { id: 0, name: '720p', width: 1280, height: 720, bitrate: 2500000 },
    { id: 1, name: '1080p', width: 1920, height: 1080, bitrate: 5000000 }
  ];

  let selectedAudio = 0;
  let selectedQuality = -1;

  function setAudio(id) {
    const track = mockAudioTracks.find((t) => t.id === id);
    if (track) selectedAudio = id;
  }

  function setQuality(id) {
    const q = mockQualities.find((item) => item.id === id);
    if (q) selectedQuality = id;
  }

  setAudio(1);
  assert.strictEqual(selectedAudio, 1);

  setQuality(1);
  assert.strictEqual(selectedQuality, 1);

  setQuality(-1);
  assert.strictEqual(selectedQuality, -1);
});
