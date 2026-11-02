-- MSPLAY initial schema
-- Apply through Supabase SQL Editor. All privileged writes are performed by the trusted backend.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('user', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active', 'expired', 'suspended', 'cancelled')),
  plan_code text not null,
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_user_id_idx on public.subscriptions(user_id);

create table if not exists public.device_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_fingerprint_hash text not null,
  device_name text,
  platform text not null check (platform in ('android_phone', 'android_tv', 'web', 'other')),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, device_fingerprint_hash)
);
create index if not exists device_sessions_user_id_idx on public.device_sessions(user_id);

-- Only non-secret client configuration belongs here. Never store provider credentials or private URLs.
create table if not exists public.app_config (
  config_key text primary key,
  config_value jsonb not null default '{}'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text,
  target_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
drop trigger if exists subscriptions_set_updated_at on public.subscriptions;
create trigger subscriptions_set_updated_at before update on public.subscriptions
for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, nullif(new.raw_user_meta_data ->> 'display_name', ''), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.subscriptions enable row level security;
alter table public.device_sessions enable row level security;
alter table public.app_config enable row level security;
alter table public.audit_logs enable row level security;

-- Remove broad/default client privileges, then grant only the required read operations.
revoke all on public.profiles, public.subscriptions, public.device_sessions, public.app_config, public.audit_logs from anon, authenticated;
grant select on public.profiles, public.subscriptions, public.device_sessions, public.app_config to authenticated;

drop policy if exists "users_read_own_profile" on public.profiles;
create policy "users_read_own_profile" on public.profiles
for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "users_read_own_subscriptions" on public.subscriptions;
create policy "users_read_own_subscriptions" on public.subscriptions
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users_read_own_devices" on public.device_sessions;
create policy "users_read_own_devices" on public.device_sessions
for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "authenticated_read_public_app_config" on public.app_config;
create policy "authenticated_read_public_app_config" on public.app_config
for select to authenticated using (is_public = true);

-- No client policies/grants for audit_logs. Admin writes and sensitive mutations go through
-- a trusted backend after it verifies the caller's Supabase Auth JWT and admin authorization.
