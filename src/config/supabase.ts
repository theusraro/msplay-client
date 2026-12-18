import { createClient } from '@supabase/supabase-js';
import { DEFAULT_SUPABASE_URL } from './constants';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;

// Suporte tanto para a nova chave pública (VITE_SUPABASE_PUBLISHABLE_KEY: sb_publishable_...)
// quanto para a chave anon legada (VITE_SUPABASE_ANON_KEY)
const rawKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  '';

export const isSupabaseConfigured = Boolean(
  rawKey &&
  !rawKey.startsWith('placeholder-') &&
  rawKey !== 'sua-anon-key-aqui'
);

const supabaseKey = isSupabaseConfigured
  ? rawKey
  : 'placeholder-anon-key-configure-env-local';

if (!isSupabaseConfigured) {
  console.warn(
    '[MSPlay] Supabase API key (VITE_SUPABASE_PUBLISHABLE_KEY ou VITE_SUPABASE_ANON_KEY) não configurada em .env.local. A autenticação real requer uma chave pública válida.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
