-- ============================================================================
-- MSPLAY 2.0 — MIGRATION 0004: CORRECAO DE SCHEMA PGCRYPTO E CONCORRENCIA NO PIN
-- Objetivo: Qualificar extensions.crypt / extensions.gen_salt, adicionar lock
--           SELECT ... FOR UPDATE, COALESCE em v_attempts e reset automatico
--           quando pin_locked_until estiver expirado, preservando SECURITY
--           DEFINER, search_path vazio, bcrypt, 5 tentativas e bloqueio de 15m.
-- Pre-requisito confirmado: extensao pgcrypto ja instalada no schema extensions.
-- ============================================================================

begin;

-- 1. RPC: DEFINICAO / ALTERACAO DE PIN PARENTAL (4 digitos, bcrypt custo 8)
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
     and user_id = v_user_id
   for update;

  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  v_attempts := coalesce(v_attempts, 0);

  if v_locked_until is not null then
    if v_locked_until > pg_catalog.now() then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'status', 'locked',
        'locked_until', v_locked_until,
        'message', 'Bloqueado por tentativas repetidas. Aguarde.'
      );
    end if;

    -- Bloqueio expirado: reinicia contador e limpa pin_locked_until antes de prosseguir
    update public.user_profiles
       set pin_failed_attempts = 0,
           pin_locked_until = null
     where id = p_profile_id
       and user_id = v_user_id;

    v_attempts := 0;
    v_locked_until := null;
  end if;

  v_clean_pin := pg_catalog.btrim(coalesce(p_new_pin, ''));
  if v_clean_pin !~ '^[0-9]{4}$' then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_format', 'message', 'O PIN deve conter exatamente 4 digitos numericos.');
  end if;

  -- Se ja existe PIN cadastrado, exige validacao do PIN antigo
  if v_current_hash is not null then
    if p_old_pin is null or extensions.crypt(p_old_pin, v_current_hash) <> v_current_hash then
      v_attempts := v_attempts + 1;
      if v_attempts >= 5 then
        update public.user_profiles
           set pin_failed_attempts = v_attempts,
               pin_locked_until = pg_catalog.now() + interval '15 minutes'
         where id = p_profile_id
           and user_id = v_user_id;
        return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'message', 'PIN incorreto. Perfil bloqueado por 15 minutos.');
      else
        update public.user_profiles
           set pin_failed_attempts = v_attempts
         where id = p_profile_id
           and user_id = v_user_id;
        return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_old_pin', 'remaining_attempts', 5 - v_attempts, 'message', 'PIN anterior incorreto.');
      end if;
    end if;
  end if;

  -- Aplica hash seguro bcrypt (cost factor 8) usando schema extensions qualificado
  update public.user_profiles
     set pin_hash = extensions.crypt(v_clean_pin, extensions.gen_salt('bf'::text, 8)),
         pin_failed_attempts = 0,
         pin_locked_until = null,
         updated_at = pg_catalog.now()
   where id = p_profile_id
     and user_id = v_user_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'pin_set', 'message', 'PIN definido com sucesso.');
end;
$$;

-- 2. RPC: VERIFICACAO EXCLUSIVA DE PIN NO SERVIDOR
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
     and user_id = v_user_id
   for update;

  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 'not_found', 'message', 'Perfil nao encontrado.');
  end if;

  v_attempts := coalesce(v_attempts, 0);

  if v_locked_until is not null then
    if v_locked_until > pg_catalog.now() then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'status', 'locked',
        'locked_until', v_locked_until,
        'message', 'Perfil bloqueado temporariamente por excesso de tentativas.'
      );
    end if;

    -- Bloqueio expirado: reinicia contador e limpa pin_locked_until antes de prosseguir
    update public.user_profiles
       set pin_failed_attempts = 0,
           pin_locked_until = null
     where id = p_profile_id
       and user_id = v_user_id;

    v_attempts := 0;
    v_locked_until := null;
  end if;

  if v_current_hash is null then
    return pg_catalog.jsonb_build_object('ok', true, 'status', 'no_pin', 'message', 'Perfil sem protecao de PIN.');
  end if;

  if p_pin is null or extensions.crypt(p_pin, v_current_hash) <> v_current_hash then
    v_attempts := v_attempts + 1;
    if v_attempts >= 5 then
      update public.user_profiles
         set pin_failed_attempts = v_attempts,
             pin_locked_until = pg_catalog.now() + interval '15 minutes'
       where id = p_profile_id
         and user_id = v_user_id;
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'locked', 'message', 'PIN incorreto. Limite excedido: bloqueado por 15 minutos.');
    else
      update public.user_profiles
         set pin_failed_attempts = v_attempts
       where id = p_profile_id
         and user_id = v_user_id;
      return pg_catalog.jsonb_build_object('ok', false, 'status', 'invalid_pin', 'remaining_attempts', 5 - v_attempts, 'message', 'PIN incorreto.');
    end if;
  end if;

  -- PIN correto: reseta contador e desbloqueia
  update public.user_profiles
     set pin_failed_attempts = 0,
         pin_locked_until = null
   where id = p_profile_id
     and user_id = v_user_id;

  return pg_catalog.jsonb_build_object('ok', true, 'status', 'verified', 'message', 'PIN validado com sucesso.');
end;
$$;

-- Preserva controle de acesso estrito (somente authenticated)
revoke all on function public.set_profile_pin(uuid, text, text) from public, anon;
grant execute on function public.set_profile_pin(uuid, text, text) to authenticated;

revoke all on function public.verify_profile_pin(uuid, text) from public, anon;
grant execute on function public.verify_profile_pin(uuid, text) to authenticated;

commit;
