/**
 * MSPLAY 2.0 - Camada de Cache do Catálogo (IndexedDB com Fallback em Memória)
 * Fase 3C: Performance e Redução de Requisições
 *
 * Princípios do Cache:
 * 1. NUNCA armazena senhas, tokens de autorização ou URLs com dados sensíveis.
 * 2. Armazena apenas modelos normalizados (categorias, canais, metadados).
 * 3. Expiração estrita por TTL configurável.
 * 4. Utiliza IndexedDB no navegador/PWA e fallback limpo em memória para testes (Node.js).
 */

interface CacheRecord<T> {
  key: string;
  data: T;
  expiresAt: number;
}

export interface ICatalogCache {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, data: T, ttlMs: number): Promise<void>;
  delete(key: string): Promise<void>;
  clear(prefix?: string): Promise<void>;
}

export class CatalogCacheService implements ICatalogCache {
  private dbName = 'msplay_catalog_db';
  private storeName = 'catalog_cache';
  private memoryFallback = new Map<string, CacheRecord<unknown>>();

  private isIndexedDBAvailable(): boolean {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  }

  private openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (!this.isIndexedDBAvailable()) {
        reject(new Error('IndexedDB não suportado'));
        return;
      }

      const request = window.indexedDB.open(this.dbName, 1);

      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  public async get<T>(key: string): Promise<T | null> {
    const now = Date.now();

    // 1. Tenta IndexedDB se disponível
    if (this.isIndexedDBAvailable()) {
      try {
        const db = await this.openDB();
        return new Promise<T | null>((resolve) => {
          const transaction = db.transaction(this.storeName, 'readonly');
          const store = transaction.objectStore(this.storeName);
          const req = store.get(key);

          req.onsuccess = () => {
            const record = req.result as CacheRecord<T> | undefined;
            if (!record) {
              resolve(null);
              return;
            }

            if (now > record.expiresAt) {
              // Registro expirado, remove em background e retorna null
              this.delete(key).catch(() => {});
              resolve(null);
            } else {
              resolve(record.data);
            }
          };

          req.onerror = () => {
            resolve(null);
          };
        });
      } catch {
        // Fallback silencioso para memória
      }
    }

    // 2. Fallback de Memória
    const record = this.memoryFallback.get(key) as CacheRecord<T> | undefined;
    if (!record) return null;

    if (now > record.expiresAt) {
      this.memoryFallback.delete(key);
      return null;
    }

    return record.data;
  }

  public async set<T>(key: string, data: T, ttlMs: number): Promise<void> {
    const expiresAt = Date.now() + ttlMs;
    const record: CacheRecord<T> = { key, data, expiresAt };

    if (this.isIndexedDBAvailable()) {
      try {
        const db = await this.openDB();
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction(this.storeName, 'readwrite');
          const store = transaction.objectStore(this.storeName);
          const req = store.put(record);

          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
        return;
      } catch {
        // Fallback para memória em caso de falha de gravação no IndexedDB
      }
    }

    this.memoryFallback.set(key, record as CacheRecord<unknown>);
  }

  public async delete(key: string): Promise<void> {
    if (this.isIndexedDBAvailable()) {
      try {
        const db = await this.openDB();
        await new Promise<void>((resolve, reject) => {
          const transaction = db.transaction(this.storeName, 'readwrite');
          const store = transaction.objectStore(this.storeName);
          const req = store.delete(key);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      } catch {
        // Fallback
      }
    }
    this.memoryFallback.delete(key);
  }

  public async clear(prefix?: string): Promise<void> {
    if (prefix) {
      // Limpeza seletiva por prefixo
      if (this.isIndexedDBAvailable()) {
        try {
          const db = await this.openDB();
          await new Promise<void>((resolve) => {
            const transaction = db.transaction(this.storeName, 'readwrite');
            const store = transaction.objectStore(this.storeName);
            const req = store.openCursor();

            req.onsuccess = (event) => {
              const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
              if (cursor) {
                if (String(cursor.key).startsWith(prefix)) {
                  cursor.delete();
                }
                cursor.continue();
              } else {
                resolve();
              }
            };
            req.onerror = () => resolve();
          });
        } catch {
          // Ignora
        }
      }

      for (const k of Array.from(this.memoryFallback.keys())) {
        if (k.startsWith(prefix)) {
          this.memoryFallback.delete(k);
        }
      }
      return;
    }

    // Limpeza total
    if (this.isIndexedDBAvailable()) {
      try {
        const db = await this.openDB();
        await new Promise<void>((resolve) => {
          const transaction = db.transaction(this.storeName, 'readwrite');
          const store = transaction.objectStore(this.storeName);
          const req = store.clear();
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
        });
      } catch {
        // Ignora
      }
    }
    this.memoryFallback.clear();
  }
}

export const catalogCache = new CatalogCacheService();
