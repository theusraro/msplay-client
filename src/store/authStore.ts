import { create } from 'zustand';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/config/supabase';
import { Profile } from '@/types/database';
import { XtreamCredentials } from '@/types/xtream';
import { STORAGE_KEYS } from '@/config/constants';
import { DeviceVerificationScheduler } from '@/services/DeviceVerificationScheduler';
import {
  getOrCreateInstanceId,
  detectPlatform,
  generateFingerprintHash,
  setStoredDeviceId,
  clearStoredDeviceId
} from '@/hooks/useDeviceSession';
import { registerDevice, revokeDevice, listUserDevices } from '@/services/deviceVerificationService';
import { useProfileStore } from '@/store/profileStore';
import { credentialStorage } from '@/services/credentialStorage';
import { catalogCache } from '@/services/catalogCache';
import { useCatalogStore } from '@/store/catalogStore';

let authSubscription: { unsubscribe: () => void } | null = null;
let currentAuthEpoch = 0;

export type DeviceSessionStatus =
  | 'idle'
  | 'registering'
  | 'active'
  | 'limit_exceeded'
  | 'subscription_inactive'
  | 'revoked'
  | 'error';

interface AuthState {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  isInitialized: boolean;
  error: string | null;

  // Controle de dispositivo e sessão ativa (Fase 2A)
  deviceId: string | null;
  deviceStatus: DeviceSessionStatus;
  deviceError: string | null;

  // Credenciais Xtream ativas em memória da sessão
  xtreamCredentials: XtreamCredentials | null;

  // Actions
  initialize: () => Promise<void>;
  fetchProfileSafe: (userId: string, epoch: number) => Promise<void>;
  registerCurrentDevice: () => Promise<{ ok: boolean; status?: string; error?: string }>;
  revokeDeviceById: (deviceId: string) => Promise<{ ok: boolean; error?: string }>;
  getUserDevices: () => Promise<Array<{ id: string; device_name: string | null; platform: string; last_seen_at: string; revoked_at: string | null }>>;
  signInWithPassword: (email: string, pass: string) => Promise<{ error?: string }>;
  signOut: () => Promise<void>;
  setXtreamCredentials: (creds: XtreamCredentials) => void;
  clearXtreamCredentials: () => void;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  profile: null,
  isLoading: true,
  isInitialized: false,
  error: null,
  deviceId: null,
  deviceStatus: 'idle',
  deviceError: null,
  xtreamCredentials: null,

  fetchProfileSafe: async (userId: string, epoch: number) => {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      // Descarte de resposta antiga caso a sessão ou usuário tenha mudado durante o fetch
      if (epoch === currentAuthEpoch) {
        set({ profile: profile as Profile | null });
      }
    } catch {
      // Falha isolada na leitura do perfil não quebra a sessão
    }
  },

  registerCurrentDevice: async () => {
    const user = get().user;
    if (!user) {
      return { ok: false, error: 'Usuário não autenticado.' };
    }

    set({ deviceStatus: 'registering', deviceError: null });

    try {
      const instanceId = getOrCreateInstanceId();
      const platform = detectPlatform();
      const fingerprintHash = await generateFingerprintHash(instanceId, user.id);
      const deviceName = `${platform.toUpperCase()} (${instanceId.slice(0, 8)})`;

      const res = await registerDevice(fingerprintHash, deviceName, platform);

      if (res.ok && res.deviceId) {
        setStoredDeviceId(res.deviceId);
        set({
          deviceId: res.deviceId,
          deviceStatus: 'active',
          deviceError: null,
        });

        // Inicia o Scheduler periódico com escutas de eventos e reconexão
        DeviceVerificationScheduler.getInstance().start(
          user.id,
          res.deviceId,
          fingerprintHash,
          {
            onSessionActive: (id) => {
              set({ deviceId: id, deviceStatus: 'active', deviceError: null });
            },
            onSessionRevoked: () => {
              set({ deviceStatus: 'revoked', deviceError: 'Dispositivo revogado remotamente.' });
            },
            onFingerprintMismatch: () => {
              set({ deviceStatus: 'error', deviceError: 'Identidade de dispositivo divergente do cadastrado.' });
            },
            onSubscriptionInactive: (msg) => {
              set({ deviceStatus: 'subscription_inactive', deviceError: msg || 'Assinatura inativa ou expirada.' });
            },
            onAuthFailed: () => {
              get().signOut();
            },
            onOperationsBlocked: () => {
              set({ deviceStatus: 'error', deviceError: 'Operações suspensas por perda prolongada de conexão.' });
            },
          }
        );

        return { ok: true, status: res.status };
      }

      if (res.status === 'limit_exceeded') {
        set({
          deviceStatus: 'limit_exceeded',
          deviceError: res.message || 'Limite máximo de 3 dispositivos atingido.',
        });
        return { ok: false, status: 'limit_exceeded', error: res.message || 'Limite de 3 dispositivos atingido.' };
      }

      if (res.status === 'subscription_inactive') {
        set({
          deviceStatus: 'subscription_inactive',
          deviceError: res.message || 'Assinatura inativa ou suspensa. Regularize seu acesso.',
        });
        return { ok: false, status: 'subscription_inactive', error: res.message || 'Assinatura inativa ou expirada.' };
      }

      const failMsg = res.message || 'Falha ao registrar dispositivo.';
      set({ deviceStatus: 'error', deviceError: failMsg });
      return { ok: false, status: res.status, error: failMsg };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na comunicação de registro.';
      set({ deviceStatus: 'error', deviceError: msg });
      return { ok: false, status: 'error', error: msg };
    }
  },

  revokeDeviceById: async (deviceId: string) => {
    try {
      const res = await revokeDevice(deviceId);
      if (res.ok) {
        if (get().deviceId === deviceId) {
          DeviceVerificationScheduler.getInstance().stop();
          clearStoredDeviceId();
          set({
            deviceId: null,
            deviceStatus: 'revoked',
            deviceError: 'Dispositivo revogado com sucesso.',
          });
        }
        return { ok: true };
      }
      return { ok: false, error: res.message || 'Falha ao revogar dispositivo.' };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : 'Erro na revogação.' };
    }
  },

  getUserDevices: async () => {
    const res = await listUserDevices();
    if (res.ok && res.devices) {
      return res.devices;
    }
    return [];
  },

  initialize: async () => {
    // Idempotência estrita: se já inicializado com sucesso, não repete
    if (get().isInitialized) return;
    set({ isLoading: true, error: null });

    // Encerra qualquer inscrição órfã anterior para garantir exatamente um listener ativo
    if (authSubscription) {
      authSubscription.unsubscribe();
      authSubscription = null;
    }

    currentAuthEpoch += 1;
    const epoch = currentAuthEpoch;

    try {
      // Registra o listener onAuthStateChange imediatamente para não perder nenhum evento de transição
      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, newSession) => {
        currentAuthEpoch += 1;
        const eventEpoch = currentAuthEpoch;

        if (newSession) {
          set({
            user: newSession.user,
            session: newSession,
            isLoading: false,
          });

          // Despacho assíncrono isolado para não bloquear o callback do listener
          setTimeout(() => {
            get().fetchProfileSafe(newSession.user.id, eventEpoch);
            get().registerCurrentDevice();
            useProfileStore.getState().loadProfiles();
          }, 0);
        } else {
          // Logout ou sessão encerrada: encerra scheduler e limpa credenciais locais e cache
          DeviceVerificationScheduler.getInstance().stop();
          clearStoredDeviceId();
          useProfileStore.getState().clearActiveProfile();
          useProfileStore.setState({ profiles: [], activeProfile: null, error: null });

          // Limpeza estrita de credenciais, catálogo e cache IndexedDB
          credentialStorage.clearCredentials().catch(() => {});
          catalogCache.clear().catch(() => {});
          useCatalogStore.getState().resetCatalog();

          try {
            localStorage.removeItem(STORAGE_KEYS.XTREAM_SERVER);
            localStorage.removeItem(STORAGE_KEYS.XTREAM_PORT);
            localStorage.removeItem(STORAGE_KEYS.XTREAM_USER);
          } catch {
            // Storage restritivo
          }

          set({
            user: null,
            session: null,
            profile: null,
            isLoading: false,
            xtreamCredentials: null,
            deviceId: null,
            deviceStatus: 'idle',
            deviceError: null,
          });
        }
      });

      authSubscription = subscription;

      // Obtém a sessão inicial persistida
      const { data: { session } } = await supabase.auth.getSession();

      if (epoch === currentAuthEpoch) {
        if (session) {
          set({
            user: session.user,
            session,
            isLoading: false,
            isInitialized: true,
          });
          get().fetchProfileSafe(session.user.id, epoch);
          get().registerCurrentDevice();
          useProfileStore.getState().loadProfiles();
        } else {
          set({
            user: null,
            session: null,
            profile: null,
            isLoading: false,
            isInitialized: true,
            deviceId: null,
            deviceStatus: 'idle',
            deviceError: null,
          });
        }
      }
    } catch (err: unknown) {
      // Em caso de falha de rede ou timeout, permite que initialize() possa ser chamado novamente
      if (authSubscription) {
        authSubscription.unsubscribe();
        authSubscription = null;
      }
      const message = err instanceof Error ? err.message : 'Falha ao inicializar autenticação';
      set({ isInitialized: false, isLoading: false, error: message });
    }
  },

  signInWithPassword: async (email: string, pass: string) => {
    set({ isLoading: true, error: null });

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: pass,
      });

      if (error) {
        set({ isLoading: false, error: error.message });
        return { error: error.message };
      }

      if (data.user) {
        currentAuthEpoch += 1;
        const epoch = currentAuthEpoch;

        set({
          user: data.user,
          session: data.session,
          isLoading: false,
        });

        get().fetchProfileSafe(data.user.id, epoch);

        // Registro imediato do dispositivo na Fase 2A
        const regResult = await get().registerCurrentDevice();
        if (!regResult.ok) {
          return { error: regResult.error || 'Não foi possível validar o dispositivo para esta conta.' };
        }
      }

      return {};
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Erro inesperado ao realizar login';
      set({ isLoading: false, error: message });
      return { error: message };
    }
  },

  signOut: async () => {
    set({ isLoading: true });

    // Encerra imediatamente o scheduler e aborta qualquer RPC em trânsito
    DeviceVerificationScheduler.getInstance().stop();
    clearStoredDeviceId();
    useProfileStore.getState().clearActiveProfile();
    useProfileStore.setState({ profiles: [], activeProfile: null, error: null });

    // Limpeza estrita de credenciais, catálogo e cache IndexedDB
    await credentialStorage.clearCredentials().catch(() => {});
    await catalogCache.clear().catch(() => {});
    useCatalogStore.getState().resetCatalog();

    try {
      await supabase.auth.signOut();
    } catch {
      // Prossegue com a limpeza local mesmo se a chamada de rede falhar
    }

    try {
      localStorage.removeItem(STORAGE_KEYS.XTREAM_SERVER);
      localStorage.removeItem(STORAGE_KEYS.XTREAM_PORT);
      localStorage.removeItem(STORAGE_KEYS.XTREAM_USER);
    } catch {
      // Storage restritivo
    }

    set({
      user: null,
      session: null,
      profile: null,
      isLoading: false,
      xtreamCredentials: null,
      deviceId: null,
      deviceStatus: 'idle',
      deviceError: null,
    });
  },

  setXtreamCredentials: (creds: XtreamCredentials) => {
    set({ xtreamCredentials: creds });
    // Salva exclusivamente no credentialStorage seguro (memória / Keystore)
    credentialStorage.saveCredentials({
      username: creds.username,
      password: creds.password,
    }).catch(() => {});

    // Remove qualquer vestígio de credencial que possa estar em LocalStorage
    try {
      localStorage.removeItem(STORAGE_KEYS.XTREAM_SERVER);
      localStorage.removeItem(STORAGE_KEYS.XTREAM_PORT);
      localStorage.removeItem(STORAGE_KEYS.XTREAM_USER);
    } catch {
      // Storage restritivo
    }
  },

  clearXtreamCredentials: () => {
    credentialStorage.clearCredentials().catch(() => {});
    set({ xtreamCredentials: null });
  },
}));
