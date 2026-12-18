import { create } from 'zustand';
import { UserProfile, CreateProfileResult, VerifyPinResult, GenericProfileMutationResult } from '@/types/profile';
import {
  fetchUserProfiles,
  createProfile,
  updateProfile,
  deleteProfile,
  verifyProfilePin,
  setProfilePin,
  removeProfilePin
} from '@/services/profileService';
import { getStoredDeviceId } from '@/hooks/useDeviceSession';

function getActiveProfileStorageKey(): string {
  const deviceId = getStoredDeviceId() || 'default_device';
  return `msplay_active_profile_${deviceId}`;
}

interface ProfileState {
  profiles: UserProfile[];
  activeProfile: UserProfile | null;
  isLoading: boolean;
  error: string | null;

  // Controle de Modal de PIN
  isPinModalOpen: boolean;
  targetProfileForPin: UserProfile | null;
  pinError: string | null;

  // Actions
  loadProfiles: () => Promise<void>;
  selectProfileDirectly: (profile: UserProfile) => void;
  requestProfileSelection: (profile: UserProfile) => Promise<{ needsPin: boolean; success: boolean }>;
  submitPin: (pin: string) => Promise<VerifyPinResult>;
  cancelPinModal: () => void;
  createProfile: (name: string, avatarId?: string, isKids?: boolean) => Promise<CreateProfileResult>;
  updateProfile: (profileId: string, name: string, avatarId: string, isKids: boolean) => Promise<GenericProfileMutationResult>;
  deleteProfile: (profileId: string) => Promise<GenericProfileMutationResult>;
  setupProfilePin: (profileId: string, newPin: string, oldPin?: string) => Promise<GenericProfileMutationResult>;
  clearProfilePin: (profileId: string, pin: string) => Promise<GenericProfileMutationResult>;
  clearActiveProfile: () => void;
}

export const useProfileStore = create<ProfileState>((set, get) => ({
  profiles: [],
  activeProfile: null,
  isLoading: false,
  error: null,
  isPinModalOpen: false,
  targetProfileForPin: null,
  pinError: null,

  loadProfiles: async () => {
    set({ isLoading: true, error: null });

    const res = await fetchUserProfiles();

    if (res.ok && res.profiles) {
      const savedProfileId = localStorage.getItem(getActiveProfileStorageKey());
      let currentActive = get().activeProfile;

      // Se não há perfil ativo em memória, tenta restaurar o salvo por dispositivo
      if (!currentActive && savedProfileId) {
        const found = res.profiles.find((p) => p.id === savedProfileId);
        if (found) {
          // Se o perfil salvo possui PIN, não auto-seleciona sem validação
          if (!found.has_pin) {
            currentActive = found;
          }
        }
      }

      set({
        profiles: res.profiles,
        activeProfile: currentActive || null,
        isLoading: false,
      });
    } else {
      set({
        profiles: [],
        isLoading: false,
        error: res.error || 'Erro ao carregar perfis.',
      });
    }
  },

  selectProfileDirectly: (profile: UserProfile) => {
    try {
      localStorage.setItem(getActiveProfileStorageKey(), profile.id);
    } catch {
      // Storage restritivo
    }
    set({
      activeProfile: profile,
      isPinModalOpen: false,
      targetProfileForPin: null,
      pinError: null,
    });
  },

  requestProfileSelection: async (profile: UserProfile) => {
    const current = get().activeProfile;

    // Regra Parental: Se o perfil de destino possui PIN OU se está alternando de um perfil Kids para um perfil Adulto
    const switchingFromKidsToAdult = current?.is_kids && !profile.is_kids;

    if (profile.has_pin || switchingFromKidsToAdult) {
      set({
        isPinModalOpen: true,
        targetProfileForPin: profile,
        pinError: null,
      });
      return { needsPin: true, success: false };
    }

    // Sem proteção de PIN: seleciona imediatamente
    get().selectProfileDirectly(profile);
    return { needsPin: false, success: true };
  },

  submitPin: async (pin: string) => {
    const target = get().targetProfileForPin;
    if (!target) {
      return { ok: false, status: 'not_found', message: 'Nenhum perfil selecionado para validação.' };
    }

    set({ pinError: null });
    const res = await verifyProfilePin(target.id, pin);

    if (res.ok) {
      get().selectProfileDirectly(target);
    } else {
      set({ pinError: res.message });
    }

    return res;
  },

  cancelPinModal: () => {
    set({
      isPinModalOpen: false,
      targetProfileForPin: null,
      pinError: null,
    });
  },

  createProfile: async (name: string, avatarId = 'avatar_01', isKids = false) => {
    const res = await createProfile(name, avatarId, isKids);
    if (res.ok) {
      await get().loadProfiles();
    }
    return res;
  },

  updateProfile: async (profileId: string, name: string, avatarId: string, isKids: boolean) => {
    const res = await updateProfile(profileId, name, avatarId, isKids);
    if (res.ok) {
      await get().loadProfiles();
      // Se atualizou o perfil ativo, sincroniza estado local
      if (get().activeProfile?.id === profileId) {
        const updated = get().profiles.find((p) => p.id === profileId);
        if (updated) set({ activeProfile: updated });
      }
    }
    return res;
  },

  deleteProfile: async (profileId: string) => {
    const res = await deleteProfile(profileId);
    if (res.ok) {
      if (get().activeProfile?.id === profileId) {
        get().clearActiveProfile();
      }
      await get().loadProfiles();
    }
    return res;
  },

  setupProfilePin: async (profileId: string, newPin: string, oldPin?: string) => {
    const res = await setProfilePin(profileId, newPin, oldPin);
    if (res.ok) {
      await get().loadProfiles();
    }
    return res;
  },

  clearProfilePin: async (profileId: string, pin: string) => {
    const res = await removeProfilePin(profileId, pin);
    if (res.ok) {
      await get().loadProfiles();
    }
    return res;
  },

  clearActiveProfile: () => {
    try {
      localStorage.removeItem(getActiveProfileStorageKey());
    } catch {
      // Storage restritivo
    }
    set({ activeProfile: null });
  },
}));
