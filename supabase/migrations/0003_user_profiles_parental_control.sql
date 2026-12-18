-- ============================================================================
-- MSPLAY 2.0 — MIGRATION 0003: PERFIS DE USUARIO E CONTROLE PARENTAL (FASE 2B)
-- Dependencia estrita: 0001_initial_schema.sql e 0002_device_sessions_rpcs.sql
-- Idempotencia completa e execucao atomica (BEGIN / COMMIT)
-- ============================================================================

begin;

-- 1. TABELA DE PERFIS DE VISUALIZACAO (Ate 5 por conta)
create table if not exists public.user_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 30),
  avatar_id text not null default 'avatar_01',
  is_main boolean not null default false,
  is_kids boolean not null default false,
  -- PIN armazenado exclusivamente com hash bcrypt/blowfish via pgcrypto
  pin_hash text,
  -- Coluna gerada imutavel para permitir checagem de PIN sem expor o hash criptografico
  has_pin boolean generated always as (pin_hash is not null) stored,
  pin_failed_attempts integer not null default 0,
  pin_locked_until timestamptz,
  preferences jsonb not null default '{"autoplay": true, "audio_lang": "pt", "subtitles": "off", "blocked_categories": []}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Constraint de paridade composta para integridade referencial estrita
  constraint uq_user_profiles_id_user unique (id, user_id)
);

create index if not exists idx_user_profiles_user_id on public.user_profiles(user_id);
create unique index if not exists idx_user_profiles_single_main on public.user_profiles (user_id) where is_main = true;

-- Trigger para atualizacao automatica de updated_at em user_profiles
drop trigger if exists user_profiles_set_updated_at on public.user_profiles;
create trigger user_profiles_set_updated_at before update on public.user_profiles
for each row execute function public.set_updated_at();

-- 2. TABELA DE HISTORICO E PROGRESSO DE REPRODUCAO (CONTINUAR ASSISTINDO)
create table if not exists public.watch_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  profile_id uuid not null,
  content_type text not null check (content_type in ('movie', 'series', 'live')),
  stream_id text not null,
  series_id text,
  season_number integer,
  episode_number integer,
  title text not null,
  poster_url text,
  category_id text,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  progress_seconds integer not null default 0 check (progress_seconds >= 0),
  is_completed boolean not null default false,
  -- Identificador da sessao local de reproducao e sequencia monotonica do player
  playback_session_id uuid,
  session_seq integer not null default 0,
  -- Versao estritamente incremental gerada e controlada pelo PostgreSQL (imune a relogio de cliente)
  server_version bigint not null default 1,
  last_watched_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- Chave estrangeira composta: garante no nivel do banco que profile_id e user_id sao da mesma conta
  constraint fk_watch_history_profile_user foreign key (profile_id, user_id)
    references public.user_profiles(id, user_id) on delete cascade,
  constraint uq_watch_history_profile_content unique (profile_id, content_type, stream_id)
);

create index if not exists idx_watch_history_profile_recent
  on public.watch_history (profile_id, last_watched_at desc);

create index if not exists idx_watch_history_series_ep
  on public.watch_history (profile_id, series_id, season_number, episode_number)
  where series_id is not null;

-- 3. TABELA DE FAVORITOS POR PERFIL
create table if not exists public.profile_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  profile_id uuid not null,
  content_type text not null check (content_type in ('movie', 'series', 'live')),
  stream_id text not null,
  title text not null,
  poster_url text,
  category_id text,
  created_at timestamptz not null default now(),
  -- Chave estrangeira composta: impede associacao cruzada entre contas
  constraint fk_profile_favorites_profile_user foreign key (profile_id, user_id)
    references public.user_profiles(id, user_id) on delete cascade,
  constraint uq_profile_favorites_item unique (profile_id, content_type, stream_id)
);

create index if not exists idx_profile_favorites_profile
  on public.profile_favorites (profile_id, content_type, created_at desc);

-- 4. VIEW SEGURA DE PERFIS (Exibe has_pin e oculta pin_hash por definicao)
create or replace view public.v_user_profiles with (security_invoker = true) as
select
  p.id,
  p.user_id,
  p.name,
  p.avatar_id,
  p.is_main,
  p.is_kids,
  p.has_pin,
  case
    when p.pin_locked_until is not null and p.pin_locked_until > pg_catalog.now() then true
    else false
  end as is_pin_locked,
  p.pin_locked_until,
  p.preferences,
  p.created_at,
  p.updated_at
from public.user_profiles p;

-- 5. ROW LEVEL SECURITY (RLS) E PRIVILEGIOS DE COLUNA (LEAST PRIVILEGE)
alter table public.user_profiles enable row level security;
alter table public.watch_history enable row level security;
alter table public.profile_favorites enable row level security;

-- Revoga todos os privilegios publicos e amplos
revoke all on public.user_profiles from public, anon, authenticated;
revoke all on public.watch_history from public, anon, authenticated;
revoke all on public.profile_favorites from public, anon, authenticated;
revoke all on public.v_user_profiles from public, anon, authenticated;

-- Concede SELECT restrito a colunas autorizadas (pin_hash e pin_failed_attempts OMITIDOS)
grant select (
  id, user_id, name, avatar_id, is_main, is_kids, has_pin,
  pin_locked_until, preferences, created_at, updated_at
) on public.user_profiles to authenticated;

-- Concede SELECT na View Segura
grant select on public.v_user_profiles to authenticated;

-- Concede permissoes em historico e favoritos para authenticated
grant select, insert, update, delete on public.watch_history to authenticated;
grant select, insert, update, delete on public.profile_favorites to authenticated;

-- Politicas RLS (Drop preventivo para idempotencia completa)
drop policy if exists "users_select_own_profiles" on public.user_profiles;
create policy "users_select_own_profiles" on public.user_profiles
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users_select_own_history" on public.watch_history;
create policy "users_select_own_history" on public.watch_history
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users_modify_own_history" on public.watch_history;
create policy "users_modify_own_history" on public.watch_history
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "users_select_own_favorites" on public.profile_favorites;
create policy "users_select_own_favorites" on public.profile_favorites
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "users_modify_own_favorites" on public.profile_favorites;
create policy "users_modify_own_favorites" on public.profile_favorites
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- 6. GARANTIA DE EXATAMENTE UM PERFIL PRINCIPAL POR CONTA (TRIGGER + BACKFILL)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_display_name text;
begin
  v_display_name := pg_catalog.nullif(new.raw_user_meta_data ->> 'display_name', '');

  insert into public.profiles (id, display_name, role)
  values (new.id, v_display_name, 'user')
  on conflict (id) do nothing;

  -- Cria atomicamente o perfil principal do usuario recem-criado
  insert into public.user_profiles (user_id, name, avatar_id, is_main, is_kids)
  values (new.id, coalesce(v_display_name, 'Principal'), 'avatar_01', true, false)
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Backfill idempotente para contas preexistentes criadas antes da Fase 2B
insert into public.user_profiles (user_id, name, avatar_id, is_main, is_kids)
select u.id, coalesce(p.display_name, 'Principal'), 'avatar_01', true, false
  from auth.users u
  left join public.profiles p on p.id = u.id
 where not exists (
   select 1 from public.user_profiles up where up.user_id = u.id
 )
on conflict do nothing;

-- 7. TRIGGER DE CONTROLE PARENTAL EM FAVORITOS (INSERT E UPDATE)
create or replace function public.check_profile_favorite_parental()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_kids boolean;
  v_prefs jsonb;
begin
  select is_kids, preferences into v_is_kids, v_prefs
    from public.user_profiles
   where id = new.profile_id and user_id = new.user_id;

  if v_is_kids is true and new.category_id is not null then
    if v_prefs ? 'blocked_categories' and v_prefs->'blocked_categories' @> pg_catalog.jsonb_build_array(new.category_id) then
      raise exception 'Conteudo restrito pelo controle parental.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_check_profile_favorite_parental on public.profile_favorites;
create trigger trg_check_profile_favorite_parental
before insert or update on public.profile_favorites
for each row execute function public.check_profile_favorite_parental();

-- 8. RPC: CRIACAO TRANSACIONAL DE PERFIL (Limite estrito de 5 por conta)
create or replace function public.create_user_profile(
  p_name text,
  p_avatar_id text default 'avatar_01',
  p_is_kids boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_clean_name text;
  v_clean_avatar text;
  v_count integer;
  v_is_main boolean := false;
  v_new_id uuid;
  c_max_profiles constant integer := 5;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  -- Sanitizacao
  v_clean_name := pg_catalog.btrim(coalesce(p_name, ''));
  if v_clean_name = '' or pg_catalog.char_length(v_clean_name) > 30 then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'invalid_name',
      'message', 'Nome de perfil deve ter entre 1 e 30 caracteres.'
    );
  end if;

  v_clean_avatar := pg_catalog.btrim(coalesce(p_avatar_id, 'avatar_01'));
  if v_clean_avatar = '' then
    v_clean_avatar := 'avatar_01';
  end if;

  -- Lock consultivo serializado por conta para evitar race conditions
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('public.user_profiles'),
    pg_catalog.hashtext(v_user_id::text)
  );

  select count(*)
    into v_count
    from public.user_profiles
   where user_id = v_user_id;

  if v_count >= c_max_profiles then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'limit_exceeded',
      'current_count', v_count,
      'max_profiles', c_max_profiles,
      'message', 'Limite maximo de 5 perfis por conta atingido.'
    );
  end if;

  -- Se nao ha nenhum perfil cadastrado, o primeiro e forcosamente o perfil principal
  if v_count = 0 then
    v_is_main := true;
  end if;

  insert into public.user_profiles (
    user_id,
    name,
    avatar_id,
    is_main,
    is_kids
  ) values (
    v_user_id,
    v_clean_name,
    v_clean_avatar,
    v_is_main,
    case when v_is_main then false else coalesce(p_is_kids, false) end
  )
  returning id into v_new_id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'created',
    'profile_id', v_new_id,
    'is_main', v_is_main,
    'message', 'Perfil criado com sucesso.'
  );
end;
$$;

-- 9. RPC: ATUALIZACAO DE PERFIL
create or replace function public.update_user_profile(
  p_profile_id uuid,
  p_name text,
  p_avatar_id text,
  p_is_kids boolean,
  p_preferences jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_clean_name text;
  v_clean_avatar text;
  v_is_main boolean;
  v_exists boolean;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  if p_profile_id is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_id', 'message', 'ID de perfil invalido.');
  end if;

  select true, is_main
    into v_exists, v_is_main
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if v_exists is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  v_clean_name := pg_catalog.btrim(coalesce(p_name, ''));
  if v_clean_name = '' or pg_catalog.char_length(v_clean_name) > 30 then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_name', 'message', 'Nome de perfil deve ter entre 1 e 30 caracteres.');
  end if;

  v_clean_avatar := pg_catalog.btrim(coalesce(p_avatar_id, 'avatar_01'));

  -- Perfil principal nao pode ser convertido para Kids
  if v_is_main and p_is_kids is true then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'main_cannot_be_kids', 'message', 'O perfil principal da conta nao pode ser infantil.');
  end if;

  update public.user_profiles
     set name = v_clean_name,
         avatar_id = v_clean_avatar,
         is_kids = case when v_is_main then false else coalesce(p_is_kids, false) end,
         preferences = coalesce(p_preferences, preferences),
         updated_at = pg_catalog.now()
   where id = p_profile_id
     and user_id = v_user_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'updated', 'profile_id', p_profile_id, 'message', 'Perfil atualizado com sucesso.');
end;
$$;

-- 10. RPC: EXCLUSAO DE PERFIL (Protege estritamente o perfil principal)
create or replace function public.delete_user_profile(
  p_profile_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_is_main boolean;
  v_deleted_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  select is_main
    into v_is_main
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if v_is_main is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado ou pertencente a outra conta.');
  end if;

  if v_is_main then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'cannot_delete_main', 'message', 'O perfil principal da conta nao pode ser excluido.');
  end if;

  delete from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id
  returning id into v_deleted_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'deleted', 'profile_id', v_deleted_id, 'message', 'Perfil excluido com sucesso.');
end;
$$;

-- 11. RPC: DEFINICAO / ALTERACAO DE PIN PARENTAL (4 digitos, bcrypt com custo 8)
create or replace function public.set_profile_pin(
  p_profile_id uuid,
  p_new_pin text,
  p_old_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_clean_pin text;
  v_current_hash text;
  v_locked_until timestamptz;
  v_attempts integer;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  select pin_hash, pin_locked_until, pin_failed_attempts
    into v_current_hash, v_locked_until, v_attempts
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if v_current_hash is null and not found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  if v_locked_until is not null and v_locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'message', 'Bloqueado por tentativas repetidas. Aguarde.');
  end if;

  v_clean_pin := pg_catalog.btrim(coalesce(p_new_pin, ''));
  if v_clean_pin !~ '^[0-9]{4}$' then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_format', 'message', 'O PIN deve conter exatamente 4 digitos numericos.');
  end if;

  -- Se ja existe PIN cadastrado, exige validacao do PIN antigo
  if v_current_hash is not null then
    if p_old_pin is null or public.crypt(p_old_pin, v_current_hash) <> v_current_hash then
      v_attempts := v_attempts + 1;
      if v_attempts >= 5 then
        update public.user_profiles
           set pin_failed_attempts = v_attempts,
               pin_locked_until = pg_catalog.now() + interval '15 minutes'
         where id = p_profile_id;
        return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'message', 'PIN incorreto. Perfil bloqueado por 15 minutos.');
      else
        update public.user_profiles
           set pin_failed_attempts = v_attempts
         where id = p_profile_id;
        return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_old_pin', 'remaining_attempts', 5 - v_attempts, 'message', 'PIN anterior incorreto.');
      end if;
    end if;
  end if;

  -- Aplica hash seguro bcrypt (cost factor 8)
  update public.user_profiles
     set pin_hash = public.crypt(v_clean_pin, public.gen_salt('bf', 8)),
         pin_failed_attempts = 0,
         pin_locked_until = null,
         updated_at = pg_catalog.now()
   where id = p_profile_id
     and user_id = v_user_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'pin_set', 'message', 'PIN definido com sucesso.');
end;
$$;

-- 12. RPC: VERIFICACAO EXCLUSIVA DE PIN NO SERVIDOR
create or replace function public.verify_profile_pin(
  p_profile_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_current_hash text;
  v_locked_until timestamptz;
  v_attempts integer;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  select pin_hash, pin_locked_until, pin_failed_attempts
    into v_current_hash, v_locked_until, v_attempts
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  if v_locked_until is not null and v_locked_until > pg_catalog.now() then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'locked_until', v_locked_until, 'message', 'Perfil bloqueado temporariamente por excesso de tentativas.');
  end if;

  if v_current_hash is null then
    return pg_catalog.jsonb_build_object('ok', true, 'status', 'no_pin', 'message', 'Perfil sem protecao de PIN.');
  end if;

  if p_pin is null or public.crypt(p_pin, v_current_hash) <> v_current_hash then
    v_attempts := v_attempts + 1;
    if v_attempts >= 5 then
      update public.user_profiles
         set pin_failed_attempts = v_attempts,
             pin_locked_until = pg_catalog.now() + interval '15 minutes'
       where id = p_profile_id;
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'message', 'PIN incorreto. Limite excedido: bloqueado por 15 minutos.');
    else
      update public.user_profiles
         set pin_failed_attempts = v_attempts
       where id = p_profile_id;
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_pin', 'remaining_attempts', 5 - v_attempts, 'message', 'PIN incorreto.');
    end if;
  end if;

  -- PIN correto: reseta contador e desbloqueia
  update public.user_profiles
     set pin_failed_attempts = 0,
         pin_locked_until = null
   where id = p_profile_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'verified', 'message', 'PIN validado com sucesso.');
end;
$$;

-- 13. RPC: REMOCAO DE PIN
create or replace function public.remove_profile_pin(
  p_profile_id uuid,
  p_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verify jsonb;
begin
  v_verify := public.verify_profile_pin(p_profile_id, p_pin);
  if not (v_verify ->> 'ok')::boolean then
    return v_verify;
  end if;

  update public.user_profiles
     set pin_hash = null,
         pin_failed_attempts = 0,
         pin_locked_until = null,
         updated_at = pg_catalog.now()
   where id = p_profile_id
     and user_id = auth.uid();

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'pin_removed', 'message', 'PIN removido com sucesso.');
end;
$$;

-- 14. RPC: AUTORIZACAO PREVIA DE REPRODUCAO NO PLANO DE CONTROLE (SUPABASE)
create or replace function public.authorize_playback(
  p_profile_id uuid,
  p_content_type text,
  p_stream_id text,
  p_category_id text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_is_kids boolean;
  v_preferences jsonb;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  select is_kids, preferences
    into v_is_kids, v_preferences
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if v_is_kids is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  -- Se perfil infantil e categoria bloqueada, proibe autorizacao de reproducao
  if v_is_kids is true and p_category_id is not null then
    if v_preferences ? 'blocked_categories' and
       v_preferences->'blocked_categories' @> pg_catalog.jsonb_build_array(p_category_id) then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'status', 'parental_blocked',
        'message', 'Reproducao bloqueada pelo controle parental.'
      );
    end if;
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'authorized',
    'message', 'Reproducao autorizada.'
  );
end;
$$;

-- 15. RPC: SALVAMENTO ATOMICO DE PROGRESSO COM VERSIONAMENTO CONTROLADO PELO POSTGRESQL
create or replace function public.save_watch_progress(
  p_profile_id uuid,
  p_content_type text,
  p_stream_id text,
  p_title text,
  p_poster_url text,
  p_duration_seconds integer,
  p_progress_seconds integer,
  p_series_id text default null,
  p_season_number integer default null,
  p_episode_number integer default null,
  p_category_id text default null,
  p_playback_session_id uuid default null,
  p_session_seq integer default 0,
  p_is_seek boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_is_completed boolean := false;
  v_is_kids boolean;
  v_preferences jsonb;
  v_new_version bigint;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  -- 1. Valida se o perfil pertence ao usuario autenticado
  select is_kids, preferences
    into v_is_kids, v_preferences
    from public.user_profiles
   where id = p_profile_id
     and user_id = v_user_id;

  if v_is_kids is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  -- 2. Validacao de Controle Parental no Servidor para perfis Kids
  if v_is_kids is true and p_category_id is not null then
    if v_preferences ? 'blocked_categories' and
       v_preferences->'blocked_categories' @> pg_catalog.jsonb_build_array(p_category_id) then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'status', 'blocked_category',
        'message', 'Conteudo restrito para perfil infantil.'
      );
    end if;
  end if;

  if p_duration_seconds > 0 and p_progress_seconds >= (p_duration_seconds * 0.9) then
    v_is_completed := true;
  end if;

  -- 3. Upsert atomico no PostgreSQL com controle de versao do servidor
  insert into public.watch_history (
    user_id,
    profile_id,
    content_type,
    stream_id,
    series_id,
    season_number,
    episode_number,
    title,
    poster_url,
    category_id,
    duration_seconds,
    progress_seconds,
    is_completed,
    playback_session_id,
    session_seq,
    server_version,
    last_watched_at
  ) values (
    v_user_id,
    p_profile_id,
    p_content_type,
    p_stream_id,
    p_series_id,
    p_season_number,
    p_episode_number,
    pg_catalog.substr(p_title, 1, 200),
    p_poster_url,
    p_category_id,
    greatest(0, coalesce(p_duration_seconds, 0)),
    greatest(0, coalesce(p_progress_seconds, 0)),
    v_is_completed,
    p_playback_session_id,
    greatest(0, coalesce(p_session_seq, 0)),
    1,
    pg_catalog.now()
  )
  on conflict (profile_id, content_type, stream_id) do update
  set progress_seconds = case
        -- Se for a mesma sessao e a sequencia avancou, aceita a nova posicao mesmo se menor (rewind voluntario)
        when public.watch_history.playback_session_id = excluded.playback_session_id and excluded.session_seq > public.watch_history.session_seq then excluded.progress_seconds
        -- Se for seek voluntario explicito
        when coalesce(p_is_seek, false) is true then excluded.progress_seconds
        -- Se for uma nova sessao de reproducao (ex: outro aparelho ou reabertura do player)
        when public.watch_history.playback_session_id is distinct from excluded.playback_session_id then excluded.progress_seconds
        -- Caso contrario (mesma sessao sem seek), nao regride progresso
        else greatest(public.watch_history.progress_seconds, excluded.progress_seconds)
      end,
      duration_seconds = greatest(public.watch_history.duration_seconds, excluded.duration_seconds),
      is_completed = (public.watch_history.is_completed or excluded.is_completed),
      series_id = coalesce(excluded.series_id, public.watch_history.series_id),
      season_number = coalesce(excluded.season_number, public.watch_history.season_number),
      episode_number = coalesce(excluded.episode_number, public.watch_history.episode_number),
      title = excluded.title,
      poster_url = coalesce(excluded.poster_url, public.watch_history.poster_url),
      category_id = coalesce(excluded.category_id, public.watch_history.category_id),
      playback_session_id = coalesce(excluded.playback_session_id, public.watch_history.playback_session_id),
      session_seq = case
        when public.watch_history.playback_session_id = excluded.playback_session_id then greatest(public.watch_history.session_seq, excluded.session_seq)
        else excluded.session_seq
      end,
      -- Servidor incrementa a versao authoritative: o cliente nao tem poder de forjar versao alta
      server_version = public.watch_history.server_version + 1,
      last_watched_at = pg_catalog.now()
  where (
    -- Condicao de protecao contra pacotes atrasados:
    -- Se for a mesma sessao, rejeita pacotes com sequencia menor ou igual a que ja foi processada
    (public.watch_history.playback_session_id is distinct from excluded.playback_session_id)
    or
    (public.watch_history.playback_session_id = excluded.playback_session_id and excluded.session_seq > public.watch_history.session_seq)
    or
    (coalesce(p_is_seek, false) is true)
    or
    (excluded.playback_session_id is null and excluded.progress_seconds >= public.watch_history.progress_seconds)
  )
  returning server_version into v_new_version;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'saved',
    'server_version', coalesce(v_new_version, 1),
    'is_completed', v_is_completed
  );
end;
$$;

-- 16. ACL DE FUNCOES (Apenas authenticated)
revoke all on function public.create_user_profile(text, text, boolean) from public, anon;
grant execute on function public.create_user_profile(text, text, boolean) to authenticated;

revoke all on function public.update_user_profile(uuid, text, text, boolean, jsonb) from public, anon;
grant execute on function public.update_user_profile(uuid, text, text, boolean, jsonb) to authenticated;

revoke all on function public.delete_user_profile(uuid) from public, anon;
grant execute on function public.delete_user_profile(uuid) to authenticated;

revoke all on function public.set_profile_pin(uuid, text, text) from public, anon;
grant execute on function public.set_profile_pin(uuid, text, text) to authenticated;

revoke all on function public.verify_profile_pin(uuid, text) from public, anon;
grant execute on function public.verify_profile_pin(uuid, text) to authenticated;

revoke all on function public.remove_profile_pin(uuid, text) from public, anon;
grant execute on function public.remove_profile_pin(uuid, text) to authenticated;

revoke all on function public.authorize_playback(uuid, text, text, text) from public, anon;
grant execute on function public.authorize_playback(uuid, text, text, text) to authenticated;

revoke all on function public.save_watch_progress(uuid, text, text, text, text, integer, integer, text, integer, integer, text, uuid, integer, boolean) from public, anon;
grant execute on function public.save_watch_progress(uuid, text, text, text, text, integer, integer, text, integer, integer, text, uuid, integer, boolean) to authenticated;

commit;
