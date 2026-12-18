/**
 * MSPLAY 2.0 - Abstração de Armazenamento Seguro de Credenciais
 * Fase 3C: Isolamento de Credenciais Xtream e Prevenção de Exposição
 *
 * Princípios de Segurança:
 * 1. LocalStorage e IndexedDB NÃO são considerados armazenamento seguro.
 * 2. Em ambiente nativo (Android TV / Android), utiliza adaptador para Android Keystore.
 * 3. Em ambiente Web / PWA, utiliza memória volátil do processo com expiração de sessão.
 * 4. NUNCA sincroniza credenciais com tabelas públicas de banco de dados.
 * 5. Sanitização estrita de URLs e logs para impedir vazamento de senhas.
 */

import type { XtreamUserCredentials } from '../types/xtream';

export interface ICredentialStorage {
  saveCredentials(creds: XtreamUserCredentials): Promise<void>;
  getCredentials(): Promise<XtreamUserCredentials | null>;
  clearCredentials(): Promise<void>;
  hasCredentials(): Promise<boolean>;
  getStorageType(): 'android_keystore' | 'memory_session';
}

/**
 * Adaptador de Memória Volátil de Sessão (Web / PWA)
 * As credenciais residem apenas no heap da aplicação e são purgadas no logout ou fechamento.
 */
class MemorySessionCredentialAdapter implements ICredentialStorage {
  private inMemoryCredentials: XtreamUserCredentials | null = null;

  async saveCredentials(creds: XtreamUserCredentials): Promise<void> {
    if (!creds.username || !creds.password) {
      throw new Error('Credenciais inválidas fornecidas para armazenamento.');
    }
    // Armazena cópia desvinculada em memória
    this.inMemoryCredentials = {
      username: creds.username.trim(),
      password: creds.password,
    };
  }

  async getCredentials(): Promise<XtreamUserCredentials | null> {
    if (!this.inMemoryCredentials) {
      return null;
    }
    return { ...this.inMemoryCredentials };
  }

  async clearCredentials(): Promise<void> {
    this.inMemoryCredentials = null;
  }

  async hasCredentials(): Promise<boolean> {
    return this.inMemoryCredentials !== null;
  }

  getStorageType(): 'memory_session' {
    return 'memory_session';
  }
}

/**
 * Adaptador para Android Keystore (Capacitor / Android TV nativo)
 * Em tempo de execução Web, utiliza fallback gracioso sem expor dados.
 */
class AndroidKeystoreAdapter implements ICredentialStorage {
  private fallbackMemory = new MemorySessionCredentialAdapter();

  private isNativeAvailable(): boolean {
    const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null;
    return Boolean(
      win &&
      (win.AndroidBridge ||
        (win.Capacitor && typeof win.Capacitor === 'object' && (win.Capacitor as { isNativePlatform?: () => boolean }).isNativePlatform?.()))
    );
  }

  async saveCredentials(creds: XtreamUserCredentials): Promise<void> {
    if (this.isNativeAvailable()) {
      try {
        const win = window as unknown as {
          AndroidBridge?: { setSecureItem?: (key: string, val: string) => void };
        };
        if (win.AndroidBridge?.setSecureItem) {
          win.AndroidBridge.setSecureItem('xtream_user', creds.username);
          win.AndroidBridge.setSecureItem('xtream_pass', creds.password);
          return;
        }
      } catch (err) {
        console.warn('[CredentialStorage] Falha ao gravar no Android Keystore, utilizando memória protegida.', err);
      }
    }
    await this.fallbackMemory.saveCredentials(creds);
  }

  async getCredentials(): Promise<XtreamUserCredentials | null> {
    if (this.isNativeAvailable()) {
      try {
        const win = window as unknown as {
          AndroidBridge?: { getSecureItem?: (key: string) => string | null };
        };
        if (win.AndroidBridge?.getSecureItem) {
          const u = win.AndroidBridge.getSecureItem('xtream_user');
          const p = win.AndroidBridge.getSecureItem('xtream_pass');
          if (u && p) {
            return { username: u, password: p };
          }
        }
      } catch (err) {
        console.warn('[CredentialStorage] Falha ao ler do Android Keystore, buscando memória protegida.', err);
      }
    }
    return this.fallbackMemory.getCredentials();
  }

  async clearCredentials(): Promise<void> {
    if (this.isNativeAvailable()) {
      try {
        const win = window as unknown as {
          AndroidBridge?: { removeSecureItem?: (key: string) => void };
        };
        if (win.AndroidBridge?.removeSecureItem) {
          win.AndroidBridge.removeSecureItem('xtream_user');
          win.AndroidBridge.removeSecureItem('xtream_pass');
        }
      } catch {
        // Fallback silencioso
      }
    }
    await this.fallbackMemory.clearCredentials();
  }

  async hasCredentials(): Promise<boolean> {
    const creds = await this.getCredentials();
    return creds !== null;
  }

  getStorageType(): 'android_keystore' | 'memory_session' {
    return this.isNativeAvailable() ? 'android_keystore' : 'memory_session';
  }
}

/**
 * Utilitários Globais de Sanitização e Segurança de Credenciais
 */
export class CredentialSanitizer {
  /**
   * Remove senhas de URLs ou strings de log para prevenir exposição em logs e Sentry/crash reports.
   */
  public static sanitizeUrl(rawUrl: string): string {
    if (!rawUrl) return '';
    try {
      // Mascara parâmetros de query: password=... ou pass=...
      return rawUrl
        .replace(/(password=)[^&]+/gi, '$1[REDACTED]')
        .replace(/(pass=)[^&]+/gi, '$1[REDACTED]')
        .replace(/(jwt=)[^&]+/gi, '$1[REDACTED]')
        // Mascara credenciais HTTP Basic Auth se houver: http://user:pass@host
        .replace(/(https?:\/\/)([^:]+):([^@]+)@/i, '$1$2:[REDACTED]@')
        // Mascara caminhos diretos de streaming Xtream: /live/user/pass/id.ts
        .replace(/(\/(?:live|movie|series)\/[^/]+\/)([^/]+)(\/)/gi, '$1[REDACTED]$3');
    } catch {
      return '[URL_SANITIZED_DUE_TO_ERROR]';
    }
  }

  /**
   * Sanitiza objetos de erro ou strings antes de enviar a consoles ou relatórios
   */
  public static sanitizeLog(message: unknown): string {
    const str = typeof message === 'string' ? message : JSON.stringify(message);
    return this.sanitizeUrl(str);
  }
}

// Instância singleton do gerenciador de credenciais
export const credentialStorage: ICredentialStorage = new AndroidKeystoreAdapter();
