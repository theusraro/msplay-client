import { useState, useCallback } from 'react';
import { DevicePlatform } from '@/types/device';
import { STORAGE_KEYS } from '@/config/constants';

const DEVICE_ID_KEY = 'msplay_device_id';

export const getOrCreateInstanceId = (): string => {
  let instanceId = localStorage.getItem(STORAGE_KEYS.INSTANCE_ID);
  if (!instanceId) {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      instanceId = crypto.randomUUID();
    } else {
      instanceId = `inst_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    }
    localStorage.setItem(STORAGE_KEYS.INSTANCE_ID, instanceId);
  }
  return instanceId;
};

export const getStoredDeviceId = (): string | null => {
  try {
    return localStorage.getItem(DEVICE_ID_KEY);
  } catch {
    return null;
  }
};

export const setStoredDeviceId = (deviceId: string): void => {
  try {
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  } catch {
    // Silencioso se storage restritivo
  }
};

export const clearStoredDeviceId = (): void => {
  try {
    localStorage.removeItem(DEVICE_ID_KEY);
  } catch {
    // Silencioso
  }
};

export const detectPlatform = (): DevicePlatform => {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent.toLowerCase();

  const isTV =
    ua.includes('smart-tv') ||
    ua.includes('smarttv') ||
    ua.includes('googletv') ||
    ua.includes('android tv') ||
    ua.includes('crkey') ||
    (ua.includes('android') && !ua.includes('mobile'));

  if (isTV) return 'android_tv';

  if (ua.includes('android') && ua.includes('mobile')) {
    return 'android_phone';
  }

  return 'web';
};

export const generateFingerprintHash = async (instanceId: string, userId: string): Promise<string> => {
  const raw = `${instanceId.trim()}:${userId.trim()}`;

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(raw);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  throw new Error('Ambiente de execução sem suporte a Web Crypto API (SHA-256 requer HTTPS ou localhost).');
};

export const useDeviceSession = () => {
  const [instanceId] = useState<string>(getOrCreateInstanceId);
  const [platform] = useState<DevicePlatform>(detectPlatform);

  const computeFingerprint = useCallback(
    (userId: string) => generateFingerprintHash(instanceId, userId),
    [instanceId]
  );

  return {
    instanceId,
    platform,
    getStoredDeviceId,
    setStoredDeviceId,
    clearStoredDeviceId,
    generateFingerprintHash: computeFingerprint,
  };
};
