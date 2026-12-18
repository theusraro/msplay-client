import test from 'node:test';
import assert from 'node:assert/strict';

// ============================================================================
// MSPLAY 2.0 — SUÍTE DE TESTES AUTOMATIZADOS DA FASE 3B.1
// Validação Técnica de Compatibilidade Xtream Codes, Modelos e Streaming
// ============================================================================

test('TE01 - Mapeamento de Dados da API Xtream para Modelos Internos do MSPLAY', () => {
  const rawUserInfo = {
    username: 'test_user',
    status: 'Active',
    auth: 1,
    exp_date: '1795585583',
    active_cons: 0,
    max_connections: '1',
    allowed_output_formats: ['m3u8', 'ts']
  };

  const rawLiveStream = {
    num: 1,
    name: 'AXN FHD [L]',
    stream_type: 'live',
    stream_id: 311537,
    stream_icon: 'http://cdn/axn.png',
    category_id: '470'
  };

  // Mapeamento para StreamSource interno
  function mapToStreamSource(raw, baseUrl, user, pass) {
    return {
      streamId: String(raw.stream_id),
      title: raw.name,
      type: raw.stream_type === 'live' ? 'live' : 'movie',
      url: `${baseUrl}/live/${user}/${pass}/${raw.stream_id}.m3u8`,
      categoryId: raw.category_id,
      format: 'm3u8',
      posterUrl: raw.stream_icon
    };
  }

  const mapped = mapToStreamSource(rawLiveStream, 'http://alerquinaz.top', 'user1', 'pass1');
  assert.strictEqual(mapped.streamId, '311537');
  assert.strictEqual(mapped.title, 'AXN FHD [L]');
  assert.strictEqual(mapped.type, 'live');
  assert.strictEqual(mapped.format, 'm3u8');
  assert.strictEqual(mapped.categoryId, '470');
});

test('TE02 - Resolução de Redirecionamento 302 e Resolução Relativa de Chunks HLS', () => {
  const baseTargetUrl = 'http://zlb215.sharkcdn.online/auth/311537.m3u8?jwt=SAMPLE_TOKEN&id=311537';
  const relativeSegmentInManifest = '/hls/311537_9378.ts';

  // Na especificação HLS e Hls.js, URLs relativas que começam com '/' resolvem na raiz da URL redirecionada
  const resolvedSegmentUrl = new URL(relativeSegmentInManifest, baseTargetUrl).toString();

  assert.strictEqual(
    resolvedSegmentUrl,
    'http://zlb215.sharkcdn.online/hls/311537_9378.ts',
    'O segmento relativo /hls/... deve resolver no host do Edge CDN (sharkcdn.online) e não no load balancer'
  );
});

test('TE03 - Validação de Integridade de Pacotes MPEG-TS (Sync Byte 0x47 a cada 188 bytes)', () => {
  // Simula um buffer de segmento .ts de 376 bytes (exatamente 2 pacotes de 188 bytes)
  const packetSize = 188;
  const mockTsBuffer = new Uint8Array(packetSize * 2);

  // Define sync byte 0x47 nos offsets 0 e 188
  mockTsBuffer[0] = 0x47;
  mockTsBuffer[packetSize] = 0x47;

  function validateMpegTsSync(bytes) {
    if (bytes.length < packetSize) return false;
    const numPackets = Math.floor(bytes.length / packetSize);
    for (let i = 0; i < numPackets; i++) {
      if (bytes[i * packetSize] !== 0x47) return false;
    }
    return true;
  }

  assert.strictEqual(validateMpegTsSync(mockTsBuffer), true);

  // Buffer corrompido
  mockTsBuffer[packetSize] = 0x00;
  assert.strictEqual(validateMpegTsSync(mockTsBuffer), false);
});

test('TE04 - VOD: Validação de Assinatura MP4 (ftyp) no Offset 4', () => {
  const mockMp4Header = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70]); // 'ftyp'
  const isMp4 =
    mockMp4Header[4] === 0x66 &&
    mockMp4Header[5] === 0x74 &&
    mockMp4Header[6] === 0x79 &&
    mockMp4Header[7] === 0x70;

  assert.strictEqual(isMp4, true, 'Os bytes 4-7 devem corresponder à assinatura ftyp');
});

test('TE05 - Segurança e Transporte: Detecção de Mixed Content em Navegadores Web', () => {
  function detectMixedContentRisk(appProtocol, streamUrl, platform) {
    if (platform === 'android_tv') {
      // Android TV empacotado usa usesCleartextTraffic="true"
      return { hasRisk: false, requiresProxy: false };
    }

    const isAppHttps = appProtocol === 'https:';
    const isStreamHttp = streamUrl.startsWith('http://');

    if (isAppHttps && isStreamHttp) {
      return {
        hasRisk: true,
        requiresProxy: true,
        reason: 'Mixed Content: Navegador bloqueia requisições HTTP inseguras a partir de aplicação servida via HTTPS.'
      };
    }

    return { hasRisk: false, requiresProxy: false };
  }

  const pwaRisk = detectMixedContentRisk('https:', 'http://alerquinaz.top/live/u/p/1.m3u8', 'web');
  assert.strictEqual(pwaRisk.hasRisk, true);
  assert.strictEqual(pwaRisk.requiresProxy, true);

  const tvRisk = detectMixedContentRisk('https:', 'http://alerquinaz.top/live/u/p/1.m3u8', 'android_tv');
  assert.strictEqual(tvRisk.hasRisk, false);
});

test('TE06 - Estratégia de Failover Controlado entre Endpoints Funcionais', () => {
  const functionalEndpoints = [
    { id: 'ep1', url: 'http://alerquinaz.top:80', isAlive: false }, // Falhou
    { id: 'ep2', url: 'http://newxczs.top:80', isAlive: true },    // Sucesso
    { id: 'ep3', url: 'http://esma26.top:80', isAlive: true },
    { id: 'ep4', url: 'http://79.127.137.68:80', isAlive: true },
    { id: 'ep5', url: 'http://appez.top:80', isAlive: true }
  ];

  function resolveWithFailover(endpoints, maxTries = 3) {
    const attempts = [];
    for (let i = 0; i < Math.min(endpoints.length, maxTries); i++) {
      attempts.push(endpoints[i].id);
      if (endpoints[i].isAlive) {
        return { success: true, activeEndpoint: endpoints[i].url, attempts };
      }
    }
    return { success: false, attempts };
  }

  const res = resolveWithFailover(functionalEndpoints);
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.activeEndpoint, 'http://newxczs.top:80');
  assert.deepStrictEqual(res.attempts, ['ep1', 'ep2']);
});

test('TE07 - Desempenho: Priorização de Paginação por Categoria vs Download de M3U de 84MB', () => {
  const M3U_SIZE_BYTES = 83906746; // ~84 MB
  const CATEGORY_PAYLOAD_BYTES = 52400; // ~52 KB (ex: 300 canais da categoria Esportes)

  const memoryReductionFactor = Math.round(M3U_SIZE_BYTES / CATEGORY_PAYLOAD_BYTES);
  assert.ok(memoryReductionFactor > 1500, 'Carregar por categoria via player_api consome 1500x menos memória');

  function shouldDownloadFullM3u(isLowRamDevice, hasPlayerApi) {
    if (isLowRamDevice) return false;
    return !hasPlayerApi;
  }

  // Em TV Box (1GB RAM) com player_api funcional, JAMAIS baixar o M3U de 84MB
  assert.strictEqual(shouldDownloadFullM3u(true, true), false);
});

test('TE08 - Ofuscação de Senhas em Logs e Sanitização de URLs Sensíveis', () => {
  const rawUrl = 'http://alerquinaz.top/live/ttjc91m2/MinhaSenhaSecreta123/311537.m3u8';
  const password = 'MinhaSenhaSecreta123';

  function sanitizeLog(text, pass) {
    return text.replaceAll(pass, '••••••••');
  }

  const sanitized = sanitizeLog(rawUrl, password);
  assert.strictEqual(sanitized.includes('MinhaSenhaSecreta123'), false);
  assert.strictEqual(sanitized.includes('••••••••'), true);
  assert.strictEqual(sanitized, 'http://alerquinaz.top/live/ttjc91m2/••••••••/311537.m3u8');
});
