import { XtreamCredentials, DiagnosticResult } from '@/types/xtream';
import { TIMEOUTS } from '@/config/constants';

export const normalizeServerUrl = (rawUrl: string, port?: string): string => {
  let clean = rawUrl.trim();
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    clean = `http://${clean}`;
  }
  clean = clean.replace(/\/+$/, '');

  if (port && port.trim()) {
    try {
      const parsed = new URL(clean);
      parsed.port = port.trim();
      return parsed.toString().replace(/\/+$/, '');
    } catch {
      return clean;
    }
  }

  return clean;
};

export const testXtreamConnection = async (
  credentials: XtreamCredentials
): Promise<DiagnosticResult> => {
  const { serverUrl, port, username, password } = credentials;

  if (!serverUrl || !username || !password) {
    return {
      ok: false,
      type: 'invalid_url',
      message: 'Todos os campos (Servidor, Usuário e Senha) são obrigatórios.',
    };
  }

  const base = normalizeServerUrl(serverUrl, port);
  const endpoint = `${base}/player_api.php?username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUTS.DIAGNOSTIC_MS);

  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          type: 'auth_error',
          message: `O servidor recusou o acesso (HTTP ${response.status}). Conta expirada ou não autorizada.`,
        };
      }
      return {
        ok: false,
        type: 'network_or_cors',
        message: `O servidor respondeu com status de erro HTTP ${response.status}.`,
      };
    }

    const text = await response.text();
    let data: Record<string, unknown> = {};

    try {
      data = JSON.parse(text);
    } catch {
      return {
        ok: false,
        type: 'network_or_cors',
        message: 'A resposta do servidor não é um JSON válido. O endpoint pode não ser uma API Xtream Codes.',
        details: text.substring(0, 150),
      };
    }

    // A API Xtream Codes retorna user_info
    const userInfo = (data as { user_info?: { auth?: number; status?: string } }).user_info;

    if (userInfo && userInfo.auth === 0) {
      return {
        ok: false,
        type: 'auth_error',
        message: 'Credenciais inválidas: usuário ou senha incorretos no provedor.',
      };
    }

    if (userInfo && userInfo.auth === 1) {
      return {
        ok: true,
        type: 'success',
        message: `Conexão bem-sucedida! Conta ativa: ${userInfo.status || 'Ativa'}.`,
      };
    }

    // Alguns servidores retornam status em outro nó ou formato livre
    return {
      ok: true,
      type: 'success',
      message: 'Servidor respondeu com sucesso.',
    };
  } catch (error: unknown) {
    clearTimeout(timeoutId);

    if (error instanceof DOMException && error.name === 'AbortError') {
      return {
        ok: false,
        type: 'network_or_cors',
        message: 'Tempo limite esgotado ao tentar contatar o servidor (timeout).',
        details: 'O servidor demorou mais de 8 segundos para responder.',
      };
    }

    const isHttpsApp = window.location.protocol === 'https:';
    const isHttpServer = base.startsWith('http://');

    return {
      ok: false,
      type: 'network_or_cors',
      message: 'Não foi possível comunicar com o servidor do provedor.',
      details: isHttpsApp && isHttpServer
        ? 'Hipótese provável: o aplicativo está rodando sob HTTPS e seu servidor Xtream utiliza HTTP (conteúdo misto / Mixed Content bloqueado pelo navegador) ou o servidor não habilitou cabeçalhos CORS.'
        : 'Hipótese provável: servidor inacessível, porta incorreta, ou cabeçalhos CORS não permitidos para acesso direto via navegador.',
    };
  }
};
