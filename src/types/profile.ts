export interface ProfilePreferences {
  autoplay: boolean;
  audio_lang: string;
  subtitles: string;
  blocked_categories?: string[];
}

export interface UserProfile {
  id: string; // uuid
  user_id: string; // uuid da conta mestre
  name: string;
  avatar_id: string;
  is_main: boolean;
  is_kids: boolean;
  has_pin: boolean; // Booleano: frontend NUNCA recebe o pin_hash
  is_pin_locked?: boolean;
  pin_locked_until?: string | null;
  preferences: ProfilePreferences;
  created_at: string;
  updated_at: string;
}

export interface WatchHistoryItem {
  id: string;
  user_id: string;
  profile_id: string;
  content_type: 'movie' | 'series' | 'live';
  stream_id: string;
  series_id?: string | null;
  season_number?: number | null;
  episode_number?: number | null;
  title: string;
  poster_url?: string | null;
  duration_seconds: number;
  progress_seconds: number;
  is_completed: boolean;
  playback_session_id?: string | null;
  session_seq?: number;
  server_version?: number;
  last_watched_at: string;
  created_at: string;
}

export interface ProfileFavorite {
  id: string;
  user_id: string;
  profile_id: string;
  content_type: 'movie' | 'series' | 'live';
  stream_id: string;
  title: string;
  poster_url?: string | null;
  category_id?: string | null;
  created_at: string;
}

export type VerifyPinResult =
  | { ok: true; status: 'verified' | 'no_pin'; message: string }
  | { ok: false; status: 'invalid_pin'; remaining_attempts: number; message: string }
  | { ok: false; status: 'locked'; locked_until?: string; message: string }
  | { ok: false; status: 'not_found' | 'UNEXPECTED_ERROR' | 'SERVER_ERROR'; message: string };

export type CreateProfileResult =
  | { ok: true; status: 'created'; profile_id: string; is_main: boolean; message: string }
  | { ok: false; status: 'limit_exceeded'; current_count?: number; max_profiles?: number; message: string }
  | { ok: false; status: 'invalid_name' | 'UNEXPECTED_ERROR' | 'SERVER_ERROR'; message: string };

export type GenericProfileMutationResult =
  | { ok: true; status: string; message?: string }
  | { ok: false; status: string; message: string };
