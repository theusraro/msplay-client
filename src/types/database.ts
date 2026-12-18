export type UserRole = 'user' | 'admin';
export type SubscriptionStatus = 'pending' | 'active' | 'expired' | 'suspended' | 'cancelled';
export type DevicePlatform = 'android_phone' | 'android_tv' | 'web' | 'other';

export interface Profile {
  id: string; // uuid
  display_name: string | null;
  role: UserRole;
  created_at: string;
  updated_at: string;
}

export interface Subscription {
  id: string; // uuid
  user_id: string; // uuid
  status: SubscriptionStatus;
  plan_code: string;
  starts_at: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceSession {
  id: string; // uuid
  user_id: string; // uuid
  device_fingerprint_hash: string;
  device_name: string | null;
  platform: DevicePlatform;
  last_seen_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface AppConfig {
  config_key: string;
  config_value: Record<string, unknown>;
  is_public: boolean;
  updated_at: string;
}
