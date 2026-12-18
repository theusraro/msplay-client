-- ============================================================================
-- MSPLAY 2.0 — MIGRATION 0002: CONTROLE DE DISPOSITIVOS E SESSOES (FASE 2A)
-- Dependencia estrita: 0001_initial_schema.sql
-- ============================================================================

-- 1. INDICE DE APOIO DE ALTA PERFORMANCE (Dispositivos ativos por usuario)
create index if not exists idx_device_sessions_user_active
  on public.device_sessions (user_id) where revoked_at is null;

-- 2. FUNCAO DE REGISTRO E REATIVACAO
create or replace function public.register_device_session(
  p_fingerprint_hash text,
  p_device_name text,
  p_platform text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_subscription_status text;
  v_subscription_expires_at timestamptz;
  v_clean_fingerprint text;
  v_clean_name text;
  v_clean_platform text;
  v_device_id uuid;
  v_revoked_at timestamptz;
  v_active_count integer;
  c_max_devices constant integer := 3;
begin
  -- 1. Identificacao do usuario autenticado
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  -- 2. TRAVA CONSULTIVA TRANSACIONAL POR USUARIO NO POSTGRESQL
  -- Garante serializacao atômica de leituras e escritas para a mesma conta
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('public.device_sessions'),
    pg_catalog.hashtext(v_user_id::text)
  );

  -- 3. Validacao do estado da assinatura na tabela subscriptions
  -- Seleciona a assinatura ativa mais recente; se nenhuma for ativa, seleciona a mais recente
  select s.status, s.expires_at
    into v_subscription_status, v_subscription_expires_at
    from public.subscriptions s
   where s.user_id = v_user_id
   order by case
              when s.status = 'active' and (s.expires_at is null or s.expires_at > pg_catalog.now()) then 1
              else 2
            end,
            s.created_at desc
   limit 1;

  if v_subscription_status is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'subscription_inactive',
      'message', 'Nenhuma assinatura cadastrada para esta conta.'
    );
  end if;

  if v_subscription_status <> 'active' or (v_subscription_expires_at is not null and v_subscription_expires_at <= pg_catalog.now()) then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'subscription_inactive',
      'subscription_status', v_subscription_status,
      'message', 'Assinatura inativa ou expirada. Regularize seu acesso.'
    );
  end if;

  -- 4. Validacao do fingerprint (exatamente 64 caracteres hexadecimais em minusculo)
  v_clean_fingerprint := pg_catalog.lower(pg_catalog.btrim(coalesce(p_fingerprint_hash, '')));
  if v_clean_fingerprint = '' or v_clean_fingerprint !~ '^[a-f0-9]{64}$' then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'invalid_fingerprint',
      'message', 'Fingerprint invalido: deve conter exatamente 64 caracteres hexadecimais.'
    );
  end if;

  -- 5. Sanitizacao do nome do dispositivo
  v_clean_name := pg_catalog.substr(pg_catalog.btrim(coalesce(p_device_name, 'Dispositivo Desconhecido')), 1, 100);
  if v_clean_name = '' then
    v_clean_name := 'Dispositivo Desconhecido';
  end if;

  -- 6. Validacao da plataforma
  v_clean_platform := pg_catalog.lower(pg_catalog.btrim(coalesce(p_platform, 'other')));
  if v_clean_platform not in ('android_phone', 'android_tv', 'web') then
    v_clean_platform := 'other';
  end if;

  -- 7. Verifica se este aparelho ja existe para esta conta
  select s.id, s.revoked_at
    into v_device_id, v_revoked_at
    from public.device_sessions s
   where s.user_id = v_user_id
     and s.device_fingerprint_hash = v_clean_fingerprint;

  -- CASO A: Aparelho ja registrado anteriormente
  if v_device_id is not null then
    -- Subcaso A.1: Ja esta ativo -> atualiza metadados e last_seen_at
    if v_revoked_at is null then
      update public.device_sessions
         set device_name = v_clean_name,
             platform = v_clean_platform,
             last_seen_at = pg_catalog.now()
       where id = v_device_id;

      return pg_catalog.jsonb_build_object(
        'ok', true,
        'status', 'active',
        'device_id', v_device_id,
        'message', 'Sessao ativa e atualizada.'
      );
    end if;

    -- Subcaso A.2: Estava revogado e tenta reativar -> checa limite de 3 ativos
    select count(*)
      into v_active_count
      from public.device_sessions s
     where s.user_id = v_user_id
       and s.revoked_at is null;

    if v_active_count >= c_max_devices then
      return pg_catalog.jsonb_build_object(
        'ok', false,
        'status', 'limit_exceeded',
        'active_count', v_active_count,
        'max_devices', c_max_devices,
        'message', 'Limite maximo de 3 dispositivos atingido.'
      );
    end if;

    update public.device_sessions
       set device_name = v_clean_name,
           platform = v_clean_platform,
           revoked_at = null,
           last_seen_at = pg_catalog.now()
     where id = v_device_id;

    return pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'reactivated',
      'device_id', v_device_id,
      'message', 'Dispositivo reativado com sucesso.'
    );
  end if;

  -- CASO B: Novo dispositivo -> checa limite de 3 ativos
  select count(*)
    into v_active_count
    from public.device_sessions s
   where s.user_id = v_user_id
     and s.revoked_at is null;

  if v_active_count >= c_max_devices then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'limit_exceeded',
      'active_count', v_active_count,
      'max_devices', c_max_devices,
      'message', 'Limite maximo de 3 dispositivos atingido.'
    );
  end if;

  insert into public.device_sessions (
    user_id,
    device_fingerprint_hash,
    device_name,
    platform,
    last_seen_at
  ) values (
    v_user_id,
    v_clean_fingerprint,
    v_clean_name,
    v_clean_platform,
    pg_catalog.now()
  )
  returning id into v_device_id;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'registered',
    'device_id', v_device_id,
    'message', 'Dispositivo cadastrado com sucesso.'
  );
end;
$$;

-- 3. FUNCAO DE REVOGACAO
create or replace function public.revoke_device_session(
  p_device_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_updated_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  if p_device_id is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'invalid_device_id',
      'message', 'Identificador de dispositivo nulo ou invalido.'
    );
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('public.device_sessions'),
    pg_catalog.hashtext(v_user_id::text)
  );

  update public.device_sessions
     set revoked_at = pg_catalog.now()
   where id = p_device_id
     and user_id = v_user_id
     and revoked_at is null
  returning id into v_updated_id;

  if v_updated_id is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'not_found',
      'message', 'Dispositivo nao encontrado, ja revogado ou pertencente a outra conta.'
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'status', 'revoked',
    'device_id', v_updated_id,
    'message', 'Dispositivo revogado com sucesso.'
  );
end;
$$;

-- 4. FUNCAO DE VERIFICACAO BIVARIADA (UUID + FINGERPRINT)
create or replace function public.verify_device_session(
  p_device_id uuid,
  p_fingerprint_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_subscription_status text;
  v_subscription_expires_at timestamptz;
  v_clean_fingerprint text;
  v_updated_id uuid;
  v_exists boolean;
  v_db_fingerprint text;
  v_revoked_at timestamptz;
begin
  -- 1. Identificacao do usuario autenticado
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Acesso negado: usuario nao autenticado.' using errcode = '28000';
  end if;

  if p_device_id is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'invalid_device_id',
      'message', 'Identificador de dispositivo nulo ou invalido.'
    );
  end if;

  -- 2. Validacao do fingerprint recebido
  v_clean_fingerprint := pg_catalog.lower(pg_catalog.btrim(coalesce(p_fingerprint_hash, '')));
  if v_clean_fingerprint = '' or v_clean_fingerprint !~ '^[a-f0-9]{64}$' then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'invalid_fingerprint',
      'message', 'Fingerprint invalido na verificacao.'
    );
  end if;

  -- 3. Trava consultiva transacional compartilhada
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('public.device_sessions'),
    pg_catalog.hashtext(v_user_id::text)
  );

  -- 4. Validacao do estado da assinatura
  -- Seleciona a assinatura ativa mais recente; se nenhuma for ativa, seleciona a mais recente
  select s.status, s.expires_at
    into v_subscription_status, v_subscription_expires_at
    from public.subscriptions s
   where s.user_id = v_user_id
   order by case
              when s.status = 'active' and (s.expires_at is null or s.expires_at > pg_catalog.now()) then 1
              else 2
            end,
            s.created_at desc
   limit 1;

  if v_subscription_status is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'subscription_inactive',
      'message', 'Nenhuma assinatura cadastrada para esta conta.'
    );
  end if;

  if v_subscription_status <> 'active' or (v_subscription_expires_at is not null and v_subscription_expires_at <= pg_catalog.now()) then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'subscription_inactive',
      'subscription_status', v_subscription_status,
      'message', 'Assinatura inativa ou expirada. Verificacao rejeitada.'
    );
  end if;

  -- 5. Atualizacao condicional atomica bivariada (device_id + fingerprint_hash)
  update public.device_sessions
     set last_seen_at = pg_catalog.now()
   where id = p_device_id
     and user_id = v_user_id
     and device_fingerprint_hash = v_clean_fingerprint
     and revoked_at is null
  returning id into v_updated_id;

  if v_updated_id is not null then
    return pg_catalog.jsonb_build_object(
      'ok', true,
      'status', 'active',
      'device_id', v_updated_id,
      'message', 'Dispositivo ativo e verificado.'
    );
  end if;

  -- 6. Diagnostico detalhado caso o update condicional nao afete linha
  select true, s.device_fingerprint_hash, s.revoked_at
    into v_exists, v_db_fingerprint, v_revoked_at
    from public.device_sessions s
   where s.id = p_device_id
     and s.user_id = v_user_id;

  if v_exists is null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'not_found',
      'message', 'Dispositivo nao encontrado ou pertencente a outra conta.'
    );
  end if;

  -- Rejeicao imediata se o fingerprint da instalacao atual divergir do banco
  if v_db_fingerprint <> v_clean_fingerprint then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'fingerprint_mismatch',
      'message', 'Identidade do dispositivo incompativel com o registro cadastrado.'
    );
  end if;

  if v_revoked_at is not null then
    return pg_catalog.jsonb_build_object(
      'ok', false,
      'status', 'revoked',
      'device_id', p_device_id,
      'revoked_at', v_revoked_at,
      'message', 'Dispositivo revogado remotamente.'
    );
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', false,
    'status', 'inconsistent_state',
    'device_id', p_device_id,
    'message', 'Estado inconsistente durante a verificacao.'
  );
end;
$$;

-- 5. CONCESSAO EXCLUSIVA DE ACL (Bloqueia PUBLIC e anon)
revoke all on function public.register_device_session(text, text, text) from public, anon;
grant execute on function public.register_device_session(text, text, text) to authenticated;

revoke all on function public.revoke_device_session(uuid) from public, anon;
grant execute on function public.revoke_device_session(uuid) to authenticated;

revoke all on function public.verify_device_session(uuid, text) from public, anon;
grant execute on function public.verify_device_session(uuid, text) to authenticated;
