/**
 * MSPLAY 2.0 - Gerenciador de Gateways e Failover com Circuit Breaker
 * Fase 3C: Resiliência de Transporte e Desacoplamento de Infraestrutura
 *
 * Princípios de Failover:
 * 1. Circuit Breaker independente por gateway.
 * 2. Diferenciação estrita de categorias de erro:
 *    - AUTH_ERROR: NUNCA altera o gateway (a conta é global; alternar não resolverá e causará sobrecarga inútil).
 *    - NETWORK_ERROR / TIMEOUT_ERROR: Aciona rotação de gateway com quarentena (5 minutos).
 *    - CATALOG_ERROR: Alterna nó em caso de payload 500 corrompido.
 *    - CDN_ERROR: O tráfego de borda de vídeo não deve interromper sessões saudáveis por troca de gateway do portal.
 * 3. Utiliza FQDNs válidos em vez de IPs estáticos fixos, respeitando a rotação dinâmica de DNS na sub-rede 79.127.137.0/24.
 */

import type {
  XtreamGateway,
  FailoverErrorCategory,
  FailoverEvaluation,
  XtreamUserCredentials,
} from '../types/xtream';

export interface FailoverConfig {
  maxConsecutiveFailures: number;
  quarantineDurationMs: number;
  requestTimeoutMs: number;
}

const DEFAULT_FAILOVER_CONFIG: FailoverConfig = {
  maxConsecutiveFailures: 3,
  quarantineDurationMs: 5 * 60 * 1000, // 5 minutos de quarentena para nós com falha de rede repetida
  requestTimeoutMs: 5000,             // 5 segundos de timeout
};

/**
 * Gateways padrão oficiais do MSPLAY para conexões Xtream.
 * Observação: Usamos os domínios oficiais que realizam resolução dinâmica de DNS.
 */
const INITIAL_GATEWAYS: XtreamGateway[] = [
  {
    id: 'gw-alerquinaz',
    host: 'alerquinaz.top',
    port: 80,
    protocol: 'http',
    weight: 100,
    status: 'active',
    consecutiveFailures: 0,
  },
  {
    id: 'gw-newxczs',
    host: 'newxczs.top',
    port: 80,
    protocol: 'http',
    weight: 90,
    status: 'active',
    consecutiveFailures: 0,
  },
  {
    id: 'gw-esma26',
    host: 'esma26.top',
    port: 80,
    protocol: 'http',
    weight: 80,
    status: 'active',
    consecutiveFailures: 0,
  },
  {
    id: 'gw-appez',
    host: 'appez.top',
    port: 80,
    protocol: 'http',
    weight: 70,
    status: 'active',
    consecutiveFailures: 0,
  },
];

export class XtreamFailoverManager {
  private gateways: XtreamGateway[];
  private config: FailoverConfig;
  private activeGatewayIndex: number = 0;

  constructor(initialGateways: XtreamGateway[] = INITIAL_GATEWAYS, config: Partial<FailoverConfig> = {}) {
    this.gateways = initialGateways.map(gw => ({ ...gw }));
    this.config = { ...DEFAULT_FAILOVER_CONFIG, ...config };
  }

  /**
   * Atualiza dinamicamente os gateways a partir da configuração central do MSPLAY
   */
  public updateGateways(newGateways: XtreamGateway[]): void {
    if (!newGateways || newGateways.length === 0) return;
    this.gateways = newGateways.map(gw => ({ ...gw }));
    this.activeGatewayIndex = 0;
  }

  /**
   * Obtém a lista atual de gateways e seus status
   */
  public getGateways(): XtreamGateway[] {
    this.recheckQuarantines();
    return this.gateways.map(gw => ({ ...gw }));
  }

  /**
   * Retorna o gateway ativo recomendado no momento
   */
  public getActiveGateway(): XtreamGateway {
    this.recheckQuarantines();

    // 1. Tenta o gateway atual se estiver ativo
    const current = this.gateways[this.activeGatewayIndex];
    if (current && current.status === 'active') {
      return current;
    }

    // 2. Busca o primeiro gateway ativo disponível por peso
    const available = this.gateways
      .map((gw, idx) => ({ gw, idx }))
      .filter(item => item.gw.status === 'active')
      .sort((a, b) => b.gw.weight - a.gw.weight);

    if (available.length > 0) {
      this.activeGatewayIndex = available[0].idx;
      return available[0].gw;
    }

    // 3. Se todos estiverem degradados ou em quarentena, seleciona o com menor tempo restante de quarentena
    const sortedByQuarantine = this.gateways
      .map((gw, idx) => ({ gw, idx }))
      .sort((a, b) => (a.gw.quarantineUntil || 0) - (b.gw.quarantineUntil || 0));

    this.activeGatewayIndex = sortedByQuarantine[0].idx;
    return sortedByQuarantine[0].gw;
  }

  /**
   * Força a alternância para o próximo gateway disponível
   */
  public rotateGateway(reason: string): XtreamGateway {
    this.recheckQuarantines();
    const prev = this.gateways[this.activeGatewayIndex];
    if (prev) {
      prev.status = 'degraded';
    }

    const availableIndices = this.gateways
      .map((gw, idx) => ({ gw, idx }))
      .filter(item => item.idx !== this.activeGatewayIndex && item.gw.status !== 'quarantine')
      .sort((a, b) => b.gw.weight - a.gw.weight);

    if (availableIndices.length > 0) {
      this.activeGatewayIndex = availableIndices[0].idx;
    } else {
      // Se não houver outros disponíveis, faz rotação simples circular
      this.activeGatewayIndex = (this.activeGatewayIndex + 1) % this.gateways.length;
    }

    const next = this.gateways[this.activeGatewayIndex];
    console.info(`[XtreamFailover] Rotação de gateway disparada: ${prev?.host} -> ${next.host}. Motivo: ${reason}`);
    return next;
  }

  /**
   * Avalia um erro e decide se a alternância de gateway deve ocorrer
   */
  public evaluateError(
    error: unknown,
    statusCode?: number,
    responseBody?: unknown
  ): FailoverEvaluation {
    // 1. Erros de Autenticação e Conta: NUNCA troca de gateway
    if (statusCode === 401 || statusCode === 403) {
      return {
        shouldSwitchGateway: false,
        errorCategory: 'AUTH_ERROR',
        reason: `Credenciais inválidas ou acesso não autorizado (HTTP ${statusCode}).`,
      };
    }

    if (responseBody && typeof responseBody === 'object') {
      const resp = responseBody as Record<string, unknown>;
      const userInfo = resp.user_info as Record<string, unknown> | undefined;
      if (userInfo) {
        if (userInfo.auth === 0 || userInfo.status === 'Expired' || userInfo.status === 'Disabled') {
          return {
            shouldSwitchGateway: false,
            errorCategory: 'AUTH_ERROR',
            reason: `Conta Xtream expirada ou não autorizada (auth=${userInfo.auth}, status=${userInfo.status}).`,
          };
        }
      }
    }

    // 2. Erros de Timeout
    const isTimeout =
      (error instanceof Error && error.name === 'AbortError') ||
      (error instanceof Error && error.message.toLowerCase().includes('timeout'));

    if (isTimeout) {
      return {
        shouldSwitchGateway: true,
        errorCategory: 'TIMEOUT_ERROR',
        reason: 'Timeout na resposta do gateway (> ' + this.config.requestTimeoutMs + 'ms).',
      };
    }

    // 3. Erros de Rede / Conexão (502, 503, 504, Connection Refused, DNS)
    if (statusCode === 502 || statusCode === 503 || statusCode === 504) {
      return {
        shouldSwitchGateway: true,
        errorCategory: 'NETWORK_ERROR',
        reason: `Gateway retornou erro de infraestrutura HTTP ${statusCode}.`,
      };
    }

    const isNetworkErr =
      error instanceof TypeError ||
      (error instanceof Error &&
        (error.message.toLowerCase().includes('failed to fetch') ||
          error.message.toLowerCase().includes('network') ||
          error.message.toLowerCase().includes('econnrefused')));

    if (isNetworkErr) {
      return {
        shouldSwitchGateway: true,
        errorCategory: 'NETWORK_ERROR',
        reason: 'Falha de conexão de transporte ou rede com o gateway.',
      };
    }

    // 4. Erros de Catálogo / Resposta Inválida (500 ou JSON corrompido)
    if (statusCode === 500) {
      return {
        shouldSwitchGateway: true,
        errorCategory: 'CATALOG_ERROR',
        reason: 'Erro interno no servidor de catálogo do portal (HTTP 500).',
      };
    }

    // 5. Outros erros desconhecidos: por segurança não interrompe sem motivo
    return {
      shouldSwitchGateway: false,
      errorCategory: 'CATALOG_ERROR',
      reason: 'Erro genérico não atribuível a falha de rota.',
    };
  }

  /**
   * Registra sucesso em uma requisição, zerando contadores de falha
   */
  public recordSuccess(gatewayId: string, latencyMs?: number): void {
    const gw = this.gateways.find(g => g.id === gatewayId);
    if (!gw) return;

    gw.consecutiveFailures = 0;
    gw.status = 'active';
    gw.lastSuccessTimestamp = Date.now();
    gw.quarantineUntil = undefined;
    if (latencyMs !== undefined) {
      gw.lastLatencyMs = latencyMs;
    }
  }

  /**
   * Registra falha de um gateway e atualiza o Circuit Breaker
   */
  public recordFailure(gatewayId: string, category: FailoverErrorCategory): void {
    if (category === 'AUTH_ERROR') {
      // Erro de autenticação não penaliza a infraestrutura de transporte
      return;
    }

    const gw = this.gateways.find(g => g.id === gatewayId);
    if (!gw) return;

    gw.consecutiveFailures += 1;
    gw.lastFailureTimestamp = Date.now();

    if (gw.consecutiveFailures >= this.config.maxConsecutiveFailures) {
      gw.status = 'quarantine';
      gw.quarantineUntil = Date.now() + this.config.quarantineDurationMs;
      console.warn(
        `[XtreamFailover] Gateway ${gw.host} atingiu ${gw.consecutiveFailures} falhas consecutivas e entrou em quarentena até ${new Date(gw.quarantineUntil).toISOString()}`
      );
    } else {
      gw.status = 'degraded';
    }
  }

  /**
   * Constrói a URL para a API player_api.php com o gateway ativo
   */
  public buildApiUrl(
    action: string,
    params: Record<string, string | number> = {},
    creds: XtreamUserCredentials,
    targetGateway?: XtreamGateway
  ): string {
    const gw = targetGateway || this.getActiveGateway();
    const baseUrl = `${gw.protocol}://${gw.host}:${gw.port}/player_api.php`;

    const url = new URL(baseUrl);
    url.searchParams.set('username', creds.username);
    url.searchParams.set('password', creds.password);

    if (action) {
      url.searchParams.set('action', action);
    }

    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }

    return url.toString();
  }

  /**
   * Retorna a URL sanitizada para uso em logs e depuração
   */
  public buildSanitizedApiUrl(
    action: string,
    params: Record<string, string | number> = {},
    targetGateway?: XtreamGateway
  ): string {
    const gw = targetGateway || this.getActiveGateway();
    const baseUrl = `${gw.protocol}://${gw.host}:${gw.port}/player_api.php`;
    const url = new URL(baseUrl);
    url.searchParams.set('username', '[REDACTED]');
    url.searchParams.set('password', '[REDACTED]');
    if (action) {
      url.searchParams.set('action', action);
    }
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, String(value));
    }
    return url.toString();
  }

  /**
   * Reavalia gateways em quarentena para restaurar status caso o tempo tenha expirado
   */
  private recheckQuarantines(): void {
    const now = Date.now();
    for (const gw of this.gateways) {
      if (gw.status === 'quarantine' && gw.quarantineUntil && now >= gw.quarantineUntil) {
        gw.status = 'degraded'; // Retorna em observação
        gw.consecutiveFailures = 0;
        gw.quarantineUntil = undefined;
      }
    }
  }
}

// Instância singleton do gerenciador de failover
export const xtreamFailover = new XtreamFailoverManager();
