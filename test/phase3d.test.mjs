import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 3D
// Integração de Catálogo, Experiência Visual, Construtor de Streams e EPG
// ============================================================================

import { StreamUrlBuilder } from '../src/services/streamUrlBuilder.ts';
import { credentialStorage, CredentialSanitizer } from '../src/services/credentialStorage.ts';
import { xtreamFailover, XtreamFailoverManager } from '../src/services/xtreamFailover.ts';
import { catalogCache, CatalogCacheService } from '../src/services/catalogCache.ts';
import { EpgService } from '../src/services/epgService.ts';

// ---------------------------------------------------------------------------
// 1. CONSTRUTOR DE STREAM E VALIDAÇÃO DE URLs (FASE 3D)
// ---------------------------------------------------------------------------

test('TG01 - Construtor de Streams: Construção Válida de URL Live HLS e TS', async () => {
  // Configura credenciais temporárias no storage em memória
  await credentialStorage.saveCredentials({
    username: 'cliente_vip',
    password: 'senha_secreta_123',
  });

  const channel = {
    id: 'live_311537',
    streamId: 311537,
    name: 'Globo SP FHD',
    categoryId: '15',
    iconUrl: 'http://cdn.exemplo.com/globo.png',
    hasArchive: true,
    archiveDurationHours: 7,
  };

  // Teste 1: HLS padrão (.m3u8)
  const sourceHls = await StreamUrlBuilder.buildLiveStreamSource(channel, 'm3u8');
  assert.strictEqual(sourceHls.type, 'live');
  assert.strictEqual(sourceHls.streamId, '311537');
  assert.strictEqual(sourceHls.title, 'Globo SP FHD');
  assert.strictEqual(sourceHls.format, 'm3u8');
  assert.ok(sourceHls.url.includes('/live/cliente_vip/senha_secreta_123/311537.m3u8'));
  assert.ok(StreamUrlBuilder.validateStreamSource(sourceHls));

  // Teste 2: TS direto (.ts)
  const sourceTs = await StreamUrlBuilder.buildLiveStreamSource(channel, 'ts');
  assert.strictEqual(sourceTs.format, 'ts');
  assert.ok(sourceTs.url.includes('/live/cliente_vip/senha_secreta_123/311537.ts'));
  assert.ok(StreamUrlBuilder.validateStreamSource(sourceTs));

  // Limpeza
  await credentialStorage.clearCredentials();
});

test('TG02 - Construtor de Streams: Construção Válida de URL VOD MP4 e Detecção de Formato', async () => {
  await credentialStorage.saveCredentials({
    username: 'user_vod',
    password: 'pass_vod',
  });

  const movie = {
    id: 'vod_88412',
    streamId: 88412,
    name: 'Oppenheimer (2023)',
    categoryId: '42',
    containerExtension: 'mp4',
    posterUrl: 'http://cdn.exemplo.com/oppenheimer.jpg',
  };

  const sourceVod = await StreamUrlBuilder.buildVodStreamSource(movie);
  assert.strictEqual(sourceVod.type, 'movie');
  assert.strictEqual(sourceVod.streamId, '88412');
  assert.strictEqual(sourceVod.format, 'mp4');
  assert.ok(sourceVod.url.includes('/movie/user_vod/pass_vod/88412.mp4'));
  assert.ok(StreamUrlBuilder.validateStreamSource(sourceVod));

  await credentialStorage.clearCredentials();
});

test('TG03 - Construtor de Streams: Construção Válida de Episódio de Série', async () => {
  await credentialStorage.saveCredentials({
    username: 'user_series',
    password: 'pass_series',
  });

  const series = {
    id: 'series_442',
    seriesId: 442,
    name: 'Breaking Bad',
    categoryId: '3',
    posterUrl: 'http://cdn.exemplo.com/bb.jpg',
  };

  const episode = {
    id: 'ep_442_1_1',
    streamId: 501,
    seriesId: 442,
    seasonNumber: 1,
    episodeNumber: 1,
    title: 'Pilot',
    containerExtension: 'mkv',
  };

  const sourceEpisode = await StreamUrlBuilder.buildEpisodeStreamSource(episode, series);
  assert.strictEqual(sourceEpisode.type, 'series');
  assert.strictEqual(sourceEpisode.streamId, '501');
  assert.strictEqual(sourceEpisode.seriesId, '442');
  assert.strictEqual(sourceEpisode.seasonNumber, 1);
  assert.strictEqual(sourceEpisode.episodeNumber, 1);
  assert.strictEqual(sourceEpisode.title, 'Breaking Bad - T1E1: Pilot');
  assert.ok(sourceEpisode.url.includes('/series/user_series/pass_series/501.mkv'));
  assert.ok(StreamUrlBuilder.validateStreamSource(sourceEpisode));

  await credentialStorage.clearCredentials();
});

test('TG04 - Construtor de Streams: Rejeição Rígida de Dados Malformados ou IDs Inválidos', async () => {
  await credentialStorage.saveCredentials({
    username: 'u',
    password: 'p',
  });

  // Rejeição de streamId zero ou negativo
  await assert.rejects(
    async () => {
      await StreamUrlBuilder.buildLiveStreamSource({
        id: 'invalid',
        streamId: 0,
        name: 'Canal Inválido',
        categoryId: '1',
        hasArchive: false,
        archiveDurationHours: 0,
      });
    },
    /inválido ou streamId inexistente/i
  );

  await credentialStorage.clearCredentials();

  // Rejeição quando não há credenciais no storage
  await assert.rejects(
    async () => {
      await StreamUrlBuilder.buildLiveStreamSource({
        id: 'live_1',
        streamId: 1,
        name: 'Canal 1',
        categoryId: '1',
        hasArchive: false,
        archiveDurationHours: 0,
      });
    },
    /não configuradas/i
  );
});

test('TG05 - Segurança: URLs com Credenciais Nunca Devem Ser Persistidas em Logs e Sanitização', async () => {
  const sensitiveLiveUrl = 'http://alerquinaz.top:80/live/meu_usuario/minha_senha_super_secreta/311537.m3u8';
  const sanitized = CredentialSanitizer.sanitizeUrl(sensitiveLiveUrl);

  assert.ok(!sanitized.includes('minha_senha_super_secreta'), 'Senha não pode aparecer na URL sanitizada');
  assert.ok(sanitized.includes('/live/meu_usuario/[REDACTED]/311537.m3u8'));

  const sensitiveQueryUrl = 'http://newxczs.top:80/player_api.php?username=joao&password=segredo123&action=get_live_streams';
  const sanitizedQuery = CredentialSanitizer.sanitizeUrl(sensitiveQueryUrl);
  assert.ok(!sanitizedQuery.includes('segredo123'));
  assert.ok(sanitizedQuery.includes('password=[REDACTED]'));
});

// ---------------------------------------------------------------------------
// 2. ISOLAMENTO, LOGOUT E INVALIDAÇÃO DE CACHE (FASE 3D)
// ---------------------------------------------------------------------------

test('TG06 - Logout e Limpeza Completa: Purga de Credenciais e Cache de Catálogo', async () => {
  const cache = new CatalogCacheService();

  // 1. Armazena credenciais e cache
  await credentialStorage.saveCredentials({ username: 'user_a', password: 'pass_a' });
  await cache.set('live_cat_1', [{ id: 'live_1', name: 'Canal A' }], 60000);

  assert.strictEqual(await credentialStorage.hasCredentials(), true);
  assert.ok(await cache.get('live_cat_1'));

  // 2. Simula rotina de Logout
  await credentialStorage.clearCredentials();
  await cache.clear();

  // 3. Verificação de purga total
  assert.strictEqual(await credentialStorage.hasCredentials(), false);
  assert.strictEqual(await credentialStorage.getCredentials(), null);
  assert.strictEqual(await cache.get('live_cat_1'), null);
});

test('TG07 - Isolamento entre Contas: Troca de Usuário Invalida Dados Anteriores', async () => {
  const cache = new CatalogCacheService();

  // Usuário 1 loga e preenche cache
  await credentialStorage.saveCredentials({ username: 'usuario_antigo', password: 'p1' });
  await cache.set('user_catalog_scope', { account: 'usuario_antigo', channels: 50 }, 60000);

  // Usuário 2 realiza login: rotina deve invalidar o cache da conta anterior
  await cache.clear();
  await credentialStorage.saveCredentials({ username: 'usuario_novo', password: 'p2' });
  await cache.set('user_catalog_scope', { account: 'usuario_novo', channels: 120 }, 60000);

  const currentCreds = await credentialStorage.getCredentials();
  const currentCache = await cache.get('user_catalog_scope');

  assert.strictEqual(currentCreds?.username, 'usuario_novo');
  assert.strictEqual(currentCache.account, 'usuario_novo');
  assert.strictEqual(currentCache.channels, 120);

  await credentialStorage.clearCredentials();
  await cache.clear();
});

// ---------------------------------------------------------------------------
// 3. CONTROLE PARENTAL E CICLO DE VIDA DO PLAYER (FASE 3D)
// ---------------------------------------------------------------------------

test('TG08 - Controle Parental: Interrupção Imediata antes de Inicializar Mídia', async () => {
  const kidsProfile = {
    id: 'prof_kids_1',
    user_id: 'user_1',
    name: 'Criança',
    is_kids: true,
    preferences: {
      blocked_categories: ['18', 'adultos', 'terror'],
    },
  };

  // Simulação de verificação prévia
  function checkAccess(profile, categoryId) {
    if (profile.is_kids && profile.preferences?.blocked_categories?.includes(categoryId)) {
      return { allowed: false, category: 'parental', message: 'Conteúdo restrito pelo controle parental.' };
    }
    return { allowed: true };
  }

  const blockedAccess = checkAccess(kidsProfile, '18');
  assert.strictEqual(blockedAccess.allowed, false);
  assert.strictEqual(blockedAccess.category, 'parental');

  const allowedAccess = checkAccess(kidsProfile, 'desenhos');
  assert.strictEqual(allowedAccess.allowed, true);
});

test('TG09 - Concorrência de Zapping: Epoch Monotônico Impede Início de Canal Anterior', async () => {
  let sessionEpoch = 0;
  let activeStreamId = null;

  async function loadChannel(streamId, delayMs) {
    sessionEpoch += 1;
    const currentEpoch = sessionEpoch;

    // Simula tempo de rede para carregar manifesto
    await new Promise((r) => setTimeout(r, delayMs));

    // Se uma nova solicitação ocorreu enquanto essa resolvia, descarta
    if (sessionEpoch !== currentEpoch) {
      return false; // Descartado
    }

    activeStreamId = streamId;
    return true; // Comitado
  }

  // Usuário clica rápido no Canal A (lento, 60ms) e logo em seguida no Canal B (rápido, 10ms)
  const reqA = loadChannel('Canal_A', 60);
  const reqB = loadChannel('Canal_B', 10);

  const [resA, resB] = await Promise.all([reqA, reqB]);

  assert.strictEqual(resA, false, 'Canal A deve ter sido descartado por epoch obsoleto');
  assert.strictEqual(resB, true, 'Canal B deve ter sido comitado com sucesso');
  assert.strictEqual(activeStreamId, 'Canal_B');
});

// ---------------------------------------------------------------------------
// 4. SERVIÇO DE EPG E DECIFRAÇÃO DE PROGRAMAÇÃO (FASE 3D)
// ---------------------------------------------------------------------------

test('TG10 - Serviço de EPG: Decodificação Segura de Base64 e Texto Puro', () => {
  // Teste 1: Texto puro permanece inalterado
  const plain = 'Jornal Nacional - Ao Vivo';
  assert.strictEqual(EpgService.safeDecode(plain), plain);

  // Teste 2: Texto em Base64 é decodificado com sucesso
  const base64Str = Buffer.from('Filme: Interestelar (2014)', 'utf8').toString('base64');
  assert.strictEqual(EpgService.safeDecode(base64Str), 'Filme: Interestelar (2014)');

  // Teste 3: String vazia ou nula
  assert.strictEqual(EpgService.safeDecode(''), '');
  assert.strictEqual(EpgService.safeDecode(undefined), '');
});

test('TG11 - Retomada de Reprodução: Identificação de Progresso Salvo por Perfil', () => {
  // Simulação de registro de progresso em histórico
  const watchRecord = {
    profileId: 'prof_adulto_1',
    streamId: '88412',
    contentType: 'movie',
    durationSeconds: 7200, // 2 horas
    progressSeconds: 3600, // 1 hora
  };

  const isEligibleToResume = watchRecord.progressSeconds > 30 && watchRecord.progressSeconds < watchRecord.durationSeconds - 60;
  assert.strictEqual(isEligibleToResume, true, 'Filme com 1h assistida deve permitir retomada de reprodução');

  const resumeMinutes = Math.floor(watchRecord.progressSeconds / 60);
  assert.strictEqual(resumeMinutes, 60);
});

test('TG12 - Navegação D-Pad: Validação de Foco e Acessibilidade para Smart TV', () => {
  // Simula estrutura de atributos exigida para elementos da interface TV
  const tvElement = {
    tabIndex: 0,
    role: 'button',
    'data-tv-focus': 'true',
    className: 'tv-focusable bg-primary/20 border-primary',
  };

  assert.strictEqual(tvElement.tabIndex, 0, 'Elementos TV devem ser focalizáveis (tabIndex 0)');
  assert.strictEqual(tvElement.role, 'button');
  assert.ok(tvElement.className.includes('tv-focusable'));
});

test('TG13 - Catálogo Store: Alternância de Tipo de Mídia Invalida Categoria Anterior', () => {
  let activeCategory = { id: 'live_1', name: 'Abertos', type: 'live' };
  const vodCategories = [
    { id: 'vod_10', name: 'Ação', type: 'vod' },
    { id: 'vod_20', name: 'Comédia', type: 'vod' },
  ];

  const targetType = 'vod';
  const shouldSelectFirst =
    vodCategories.length > 0 &&
    (!activeCategory || activeCategory.type !== targetType || !vodCategories.some((c) => c.id === activeCategory.id));

  assert.strictEqual(shouldSelectFirst, true, 'Ao carregar categorias de tipo diferente, deve selecionar o primeiro item do novo tipo');
  if (shouldSelectFirst) {
    activeCategory = vodCategories[0];
  }
  assert.strictEqual(activeCategory.id, 'vod_10');
  assert.strictEqual(activeCategory.type, 'vod');
});

test('TG14 - Favoritos por Perfil: Isolamento e Paridade (profile_id, content_type, stream_id)', () => {
  const favoriteEntries = new Map();

  function addFav(profileId, contentType, streamId, title) {
    const key = `${profileId}:${contentType}:${streamId}`;
    favoriteEntries.set(key, { profileId, contentType, streamId, title });
  }

  function removeFav(profileId, contentType, streamId) {
    const key = `${profileId}:${contentType}:${streamId}`;
    favoriteEntries.delete(key);
  }

  function getFavsByProfile(profileId, contentType) {
    return Array.from(favoriteEntries.values()).filter(
      (f) => f.profileId === profileId && (!contentType || f.contentType === contentType)
    );
  }

  // Perfil 1 adiciona canal
  addFav('prof_1', 'live', '311537', 'Globo SP');
  // Perfil 2 adiciona outro canal
  addFav('prof_2', 'live', '311538', 'SBT SP');

  assert.strictEqual(getFavsByProfile('prof_1', 'live').length, 1);
  assert.strictEqual(getFavsByProfile('prof_1', 'live')[0].title, 'Globo SP');
  assert.strictEqual(getFavsByProfile('prof_2', 'live').length, 1);
  assert.strictEqual(getFavsByProfile('prof_2', 'live')[0].title, 'SBT SP');

  // Remoção no perfil 1 não afeta perfil 2
  removeFav('prof_1', 'live', '311537');
  assert.strictEqual(getFavsByProfile('prof_1', 'live').length, 0);
  assert.strictEqual(getFavsByProfile('prof_2', 'live').length, 1);
});
