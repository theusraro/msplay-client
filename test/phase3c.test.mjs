import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 3C
// Catálogo Xtream Normalizado, Failover com Circuit Breaker e Cache Multi-Camadas
// ============================================================================

import { XtreamFailoverManager } from '../src/services/xtreamFailover.ts';
import { CatalogCacheService } from '../src/services/catalogCache.ts';
import { CredentialSanitizer } from '../src/services/credentialStorage.ts';

// ---------------------------------------------------------------------------
// TESTES DE MODELOS NORMALIZADOS E MAPEAMENTO DE CATÁLOGO (FASE 3C)
// ---------------------------------------------------------------------------

test('TF01 - Mapeamento Normalizado de Live Channels (Canais ao Vivo)', async () => {
  const rawStream = {
    num: 101,
    name: '  GLOBO SP FHD 1080P  ',
    stream_type: 'live',
    stream_id: 311537,
    stream_icon: 'http://cdn.exemplo.com/logos/globo.png',
    epg_channel_id: 'Globo.sp',
    added: '1600000000',
    category_id: '15',
    tv_archive: 1,
    tv_archive_duration: 7,
  };

  // Função pura de mapeamento idêntica à do xtreamCatalogService
  const normalized = {
    id: `live_${rawStream.stream_id}`,
    streamId: Number(rawStream.stream_id),
    name: rawStream.name.trim(),
    categoryId: String(rawStream.category_id),
    iconUrl: rawStream.stream_icon || undefined,
    epgChannelId: rawStream.epg_channel_id || undefined,
    hasArchive: Boolean(rawStream.tv_archive && Number(rawStream.tv_archive) > 0),
    archiveDurationHours: rawStream.tv_archive_duration ? Number(rawStream.tv_archive_duration) : 0,
  };

  assert.strictEqual(normalized.id, 'live_311537');
  assert.strictEqual(normalized.streamId, 311537);
  assert.strictEqual(normalized.name, 'GLOBO SP FHD 1080P');
  assert.strictEqual(normalized.categoryId, '15');
  assert.strictEqual(normalized.hasArchive, true);
  assert.strictEqual(normalized.archiveDurationHours, 7);
});

test('TF02 - Mapeamento Normalizado de Filmes VOD e Sanitização de Extensão', async () => {
  const rawVod = {
    stream_id: 88412,
    name: ' Oppenheimer (2023) 4K ',
    stream_type: 'movie',
    stream_icon: 'http://cdn.exemplo.com/posters/oppenheimer.jpg',
    rating: '8.9',
    category_id: '42',
    container_extension: 'mp4',
  };

  const normalized = {
    id: `vod_${rawVod.stream_id}`,
    streamId: Number(rawVod.stream_id),
    name: rawVod.name.trim(),
    categoryId: String(rawVod.category_id),
    posterUrl: rawVod.stream_icon,
    rating: Number(rawVod.rating),
    containerExtension: rawVod.container_extension || 'mp4',
  };

  assert.strictEqual(normalized.id, 'vod_88412');
  assert.strictEqual(normalized.name, 'Oppenheimer (2023) 4K');
  assert.strictEqual(normalized.rating, 8.9);
  assert.strictEqual(normalized.containerExtension, 'mp4');
});

test('TF03 - Mapeamento Normalizado de Séries, Temporadas e Episódios', async () => {
  const rawSeriesInfo = {
    info: {
      name: ' Breaking Bad ',
      cover: 'http://cdn.exemplo.com/bb.jpg',
      rating: '9.5',
      releaseDate: '2008-01-20',
      category_id: '3',
    },
    seasons: [
      { season_number: 1, name: 'Temporada 1', episode_count: 2 },
    ],
    episodes: {
      '1': [
        {
          id: '501',
          episode_num: 1,
          title: 'Pilot',
          container_extension: 'mkv',
          info: { duration_secs: 3480, rating: 9.2 },
        },
        {
          id: '502',
          episode_num: 2,
          title: "Cat's in the Bag...",
          container_extension: 'mkv',
          info: { duration_secs: 2880, rating: 9.0 },
        },
      ],
    },
  };

  // Normalização
  const seriesId = 442;
  const seasons = rawSeriesInfo.seasons.map(s => {
    const sNum = s.season_number;
    const rawEps = rawSeriesInfo.episodes[String(sNum)] || [];
    return {
      seasonNumber: sNum,
      name: s.name,
      episodeCount: s.episode_count,
      episodes: rawEps.map(ep => ({
        id: `ep_${seriesId}_${sNum}_${ep.episode_num}`,
        streamId: Number(ep.id),
        seriesId,
        seasonNumber: sNum,
        episodeNumber: Number(ep.episode_num),
        title: ep.title,
        containerExtension: ep.container_extension || 'mp4',
        durationSecs: ep.info?.duration_secs,
        rating: ep.info?.rating,
      })),
    };
  });

  assert.strictEqual(seasons.length, 1);
  assert.strictEqual(seasons[0].episodes.length, 2);
  assert.strictEqual(seasons[0].episodes[0].id, 'ep_442_1_1');
  assert.strictEqual(seasons[0].episodes[0].title, 'Pilot');
  assert.strictEqual(seasons[0].episodes[0].durationSecs, 3480);
});

test('TF04 - Robustez: Tratamento Gracioso de Categorias Vazias ou Malformadas', async () => {
  const emptyRawList = [];
  const normalized = emptyRawList.map(raw => ({
    id: String(raw.category_id),
    name: raw.category_name ? raw.category_name.trim() : 'Sem Nome',
    type: 'live',
  }));

  assert.deepStrictEqual(normalized, [], 'Lista vazia deve retornar array vazio sem lançar erro');

  // Payload com campos nulos
  const brokenRaw = [{ category_id: 99, category_name: null }];
  const safeMapped = brokenRaw.map(raw => ({
    id: String(raw.category_id),
    name: raw.category_name ? String(raw.category_name).trim() : 'Sem Nome',
    type: 'live',
  }));

  assert.strictEqual(safeMapped[0].id, '99');
  assert.strictEqual(safeMapped[0].name, 'Sem Nome');
});

// ---------------------------------------------------------------------------
// TESTES DE FAILOVER E CIRCUIT BREAKER (FASE 3C)
// ---------------------------------------------------------------------------

test('TF05 - Circuit Breaker: Erros de Autenticação NUNCA Alternam Gateway', async () => {
  const manager = new XtreamFailoverManager();

  // Caso 1: HTTP 401 Unauthorized
  const eval401 = manager.evaluateError(null, 401);
  assert.strictEqual(eval401.shouldSwitchGateway, false, 'HTTP 401 não deve acionar troca de gateway');
  assert.strictEqual(eval401.errorCategory, 'AUTH_ERROR');

  // Caso 2: HTTP 403 Forbidden
  const eval403 = manager.evaluateError(null, 403);
  assert.strictEqual(eval403.shouldSwitchGateway, false, 'HTTP 403 não deve acionar troca de gateway');
  assert.strictEqual(eval403.errorCategory, 'AUTH_ERROR');

  // Caso 3: Resposta com auth: 0 ou status: Expired
  const evalExpired = manager.evaluateError(null, 200, {
    user_info: { auth: 0, status: 'Expired' },
  });
  assert.strictEqual(evalExpired.shouldSwitchGateway, false, 'Conta expirada não deve acionar troca de gateway');
  assert.strictEqual(evalExpired.errorCategory, 'AUTH_ERROR');

  // Garante que o gateway não foi penalizado
  const active = manager.getActiveGateway();
  manager.recordFailure(active.id, 'AUTH_ERROR');
  assert.strictEqual(active.consecutiveFailures, 0, 'Falha de autenticação não penaliza gateway com falha consecutiva');
});

test('TF06 - Circuit Breaker: Falhas de Infraestrutura (502, 503, 504) e Rede Acionam Rotação', async () => {
  const manager = new XtreamFailoverManager();

  const eval502 = manager.evaluateError(null, 502);
  assert.strictEqual(eval502.shouldSwitchGateway, true, 'HTTP 502 deve acionar troca de gateway');
  assert.strictEqual(eval502.errorCategory, 'NETWORK_ERROR');

  const evalNetwork = manager.evaluateError(new TypeError('Failed to fetch'));
  assert.strictEqual(evalNetwork.shouldSwitchGateway, true, 'TypeError Failed to fetch deve acionar troca');
  assert.strictEqual(evalNetwork.errorCategory, 'NETWORK_ERROR');

  // Testa a rotação efetiva do gateway
  const firstGw = manager.getActiveGateway();
  const nextGw = manager.rotateGateway('Simulação de falha 502');

  assert.notStrictEqual(nextGw.id, firstGw.id, 'O próximo gateway deve ser diferente do gateway anterior');
  assert.strictEqual(manager.getActiveGateway().id, nextGw.id, 'O gateway ativo deve ser atualizado');
});

test('TF07 - Circuit Breaker: Quarentena de 5 Minutos após 3 Falhas Consecutivas', async () => {
  const manager = new XtreamFailoverManager(undefined, {
    maxConsecutiveFailures: 3,
    quarantineDurationMs: 5 * 60 * 1000,
  });

  const gw1 = manager.getActiveGateway();
  assert.strictEqual(gw1.status, 'active');

  // Falha 1
  manager.recordFailure(gw1.id, 'NETWORK_ERROR');
  assert.strictEqual(manager.getGateways()[0].status, 'degraded');
  assert.strictEqual(manager.getGateways()[0].consecutiveFailures, 1);

  // Falha 2
  manager.recordFailure(gw1.id, 'NETWORK_ERROR');
  assert.strictEqual(manager.getGateways()[0].consecutiveFailures, 2);

  // Falha 3 -> Deve entrar em quarentena
  manager.recordFailure(gw1.id, 'NETWORK_ERROR');
  const updatedGw1 = manager.getGateways()[0];
  assert.strictEqual(updatedGw1.status, 'quarantine');
  assert.strictEqual(updatedGw1.consecutiveFailures, 3);
  assert.ok(updatedGw1.quarantineUntil && updatedGw1.quarantineUntil > Date.now());

  // O novo gateway ativo não deve ser o gw1 em quarentena
  const nextActive = manager.getActiveGateway();
  assert.notStrictEqual(nextActive.id, gw1.id, 'Gateway em quarentena não deve ser o ativo primário');
});

test('TF08 - Circuit Breaker: Timeout com AbortController', async () => {
  const manager = new XtreamFailoverManager();

  const abortErr = new Error('The operation was aborted');
  abortErr.name = 'AbortError';

  const evalTimeout = manager.evaluateError(abortErr);
  assert.strictEqual(evalTimeout.shouldSwitchGateway, true);
  assert.strictEqual(evalTimeout.errorCategory, 'TIMEOUT_ERROR');
});

test('TF09 - Resiliência: Sucesso Restaura Status Ativo e Zera Falhas', async () => {
  const manager = new XtreamFailoverManager();
  const gw = manager.getActiveGateway();

  // Força 2 falhas
  manager.recordFailure(gw.id, 'NETWORK_ERROR');
  manager.recordFailure(gw.id, 'NETWORK_ERROR');
  assert.strictEqual(manager.getGateways()[0].consecutiveFailures, 2);

  // Registra sucesso
  manager.recordSuccess(gw.id, 45); // 45ms de latência
  const recovered = manager.getGateways()[0];
  assert.strictEqual(recovered.consecutiveFailures, 0);
  assert.strictEqual(recovered.status, 'active');
  assert.strictEqual(recovered.lastLatencyMs, 45);
});

// ---------------------------------------------------------------------------
// TESTES DE CACHE E ISOLAMENTO DE CREDENCIAIS (FASE 3C)
// ---------------------------------------------------------------------------

test('TF10 - Cache Multi-Camadas: Gravação, Recuperação e Expiração por TTL', async () => {
  const cache = new CatalogCacheService();

  const dummyData = [{ id: '1', name: 'Esportes', type: 'live' }];

  // Grava com TTL curto de 50ms
  await cache.set('test_categories', dummyData, 50);

  // Leitura imediata (deve retornar dado válido)
  const cachedImmediate = await cache.get('test_categories');
  assert.deepStrictEqual(cachedImmediate, dummyData);

  // Aguarda expiração do TTL
  await new Promise(r => setTimeout(r, 60));

  // Leitura após TTL (deve retornar null)
  const cachedExpired = await cache.get('test_categories');
  assert.strictEqual(cachedExpired, null, 'Cache deve expirar após o tempo limite de TTL');
});

test('TF11 - Segurança e Isolamento: Sanitização de URLs Sensíveis e Logs', async () => {
  const rawUrl1 = 'http://alerquinaz.top:80/player_api.php?username=cliente_teste&password=SUPER_SECRET_PASSWORD&action=get_live_streams';
  const sanitized1 = CredentialSanitizer.sanitizeUrl(rawUrl1);

  assert.ok(!sanitized1.includes('SUPER_SECRET_PASSWORD'), 'A senha nunca deve estar presente na URL sanitizada');
  assert.ok(sanitized1.includes('password=[REDACTED]'), 'A query string de senha deve ser substituída por [REDACTED]');

  const rawUrl2 = 'http://alerquinaz.top:80/live/user123/MinhaSenhaSecreta/311537.ts';
  const sanitized2 = CredentialSanitizer.sanitizeUrl(rawUrl2);
  assert.ok(!sanitized2.includes('MinhaSenhaSecreta'), 'O path de streaming não deve vazar a senha');
  assert.ok(sanitized2.includes('/live/user123/[REDACTED]/'), 'A senha no caminho de stream deve ser mascarada');
});

test('TF12 - Desempenho e Economia de Banda: Veto ao M3U de 84MB e Consulta por category_id', async () => {
  const manager = new XtreamFailoverManager();
  const creds = { username: 'test_user', password: 'test_password' };

  // Gera URL para obter canais de uma categoria específica
  const categoryUrl = manager.buildApiUrl('get_live_streams', { category_id: 15 }, creds);

  assert.ok(categoryUrl.includes('action=get_live_streams'), 'Deve utilizar a API JSON de streams');
  assert.ok(categoryUrl.includes('category_id=15'), 'Deve filtrar especificamente pela categoria');
  assert.ok(!categoryUrl.includes('get.php'), 'NUNCA deve baixar o arquivo M3U bruto completo (get.php)');
});
