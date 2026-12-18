export const APP_NAME = 'MSPlay';
export const APP_VERSION = '2.0.0';

export const DEFAULT_SUPABASE_URL = 'https://swfbotcjatlnmugxduku.supabase.co';

export const STORAGE_KEYS = {
  INSTANCE_ID: 'msplay_instance_id',
  XTREAM_SERVER: 'msplay_xtream_server',
  XTREAM_PORT: 'msplay_xtream_port',
  XTREAM_USER: 'msplay_xtream_user',
  // AVISO: Senhas não são persistidas em texto em localStorage
} as const;

export const TIMEOUTS = {
  AUTH_REQUEST_MS: 10000,
  DIAGNOSTIC_MS: 8000,
} as const;
