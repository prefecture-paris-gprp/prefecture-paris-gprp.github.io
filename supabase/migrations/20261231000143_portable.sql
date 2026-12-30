-- =============================================================================
-- Version portable (téléphone en jeu) : connexion par code à usage unique, un appareil
-- par code, appareil connecté jusqu'à révocation. Même base, mêmes fonctions, même journal.
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('portable.access', 'Portable', 'Version portable', 'Générer un code de connexion et utiliser la version portable (impôts, rétentions et suspensions, radiations)', true)
on conflict (code) do nothing;
insert into public.user_permissions(user_id, permission_code)
select distinct user_id, 'portable.access' from public.user_permissions where permission_code = 'admin.permissions'
on conflict do nothing;

-- Codes à usage unique (seule l'empreinte est conservée), valables 10 minutes.
create table public.portable_codes (
  code_hash text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz
);
create index portable_codes_user_idx on public.portable_codes(user_id);
alter table public.portable_codes enable row level security;
revoke all on public.portable_codes from anon, authenticated;

-- Appareils appairés : une session de connexion chacun.
create table public.portable_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid not null unique,
  label text not null check (length(label) between 1 and 60),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id)
);
create index portable_devices_user_idx on public.portable_devices(user_id);
alter table public.portable_devices enable row level security;
revoke all on public.portable_devices from anon, authenticated;

-- Tentatives de code erronées (limite globale contre la recherche au hasard).
create table public.portable_pair_failures (at timestamptz not null default now());
create index portable_pair_failures_at_idx on public.portable_pair_failures(at);
alter table public.portable_pair_failures enable row level security;
revoke all on public.portable_pair_failures from anon, authenticated;

-- Génère un code (les codes encore valables de la personne sont annulés).
create or replace function public.portable_code_create()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_code text := ''; v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v_exp timestamptz := now() + interval '10 minutes'; b bytea;
begin
  perform private.require_perm('portable.access');
  if current_setting('app.view_as_real', true) is not null and current_setting('app.view_as_real', true) <> '' then
    raise exception 'Impossible en aperçu' using errcode = '42501';
  end if;
  b := uuid_send(gen_random_uuid());
  for i in 0..7 loop v_code := v_code || substr(v_alpha, 1 + (get_byte(b, i) % 32), 1); end loop;
  update public.portable_codes set used_at = now() where user_id = v_uid and used_at is null;
  insert into public.portable_codes(code_hash, user_id, expires_at) values (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), v_uid, v_exp);
  perform private.audit('portable_code_create', 'portable_codes', v_uid::text, null, jsonb_build_object('expires_at', v_exp), 'securite');
  return jsonb_build_object('code', v_code, 'expires_at', v_exp);
end $$;
revoke all on function public.portable_code_create() from public, anon;
grant execute on function public.portable_code_create() to authenticated;

-- Appairage (fonction portable-pair, rôle service) : vérifie et consomme le code.
create or replace function public.portable_pair_claim(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.portable_codes; v_email text; v_ok boolean;
begin
  if (select count(*) from public.portable_pair_failures where at > now() - interval '5 minutes') >= 30 then
    raise exception 'Trop de tentatives : réessayez dans quelques minutes' using errcode = '42501';
  end if;
  select * into c from public.portable_codes
  where code_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex') for update;
  if c.code_hash is null or c.used_at is not null or c.expires_at < now() then
    insert into public.portable_pair_failures default values;
    delete from public.portable_pair_failures where at < now() - interval '1 hour';
    raise exception 'Code invalide ou expiré : générez-en un nouveau sur le site' using errcode = '22023';
  end if;
  update public.portable_codes set used_at = now() where code_hash = c.code_hash;
  select exists (select 1 from public.profiles p where p.id = c.user_id and p.status = 'approved')
     and exists (select 1 from private.effective_permissions(c.user_id) e where e.permission_code = 'portable.access') into v_ok;
  if not v_ok then raise exception 'Accès à la version portable non autorisé pour ce compte' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = c.user_id;
  return jsonb_build_object('user_id', c.user_id, 'email', v_email);
end $$;

create or replace function public.portable_device_register(p_user uuid, p_session uuid, p_label text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_label text := left(coalesce(nullif(trim(p_label), ''), 'Téléphone'), 60);
begin
  insert into public.portable_devices(user_id, session_id, label) values (p_user, p_session, v_label) returning id into v_id;
  perform private.audit('portable_device_pair', 'portable_devices', v_id::text, null, jsonb_build_object('user_id', p_user, 'label', v_label), 'securite');
  perform private.notify(p_user, 'securite', 'Nouvel appareil portable connecté', v_label, '/appareils-portables', 'high', 'portable_devices', v_id::text);
  return v_id;
end $$;
revoke all on function public.portable_pair_claim(text), public.portable_device_register(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.portable_pair_claim(text), public.portable_device_register(uuid, uuid, text) to service_role;

-- Appareils de la personne (ou de tous, avec admin.users).
create or replace function public.portable_devices_list(p_all boolean default false)
returns table (id uuid, user_id uuid, user_name text, label text, created_at timestamptz, last_seen_at timestamptz, revoked_at timestamptz, current boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_all then perform private.require_perm('admin.users'); end if;
  return query select d.id, d.user_id, p.rp_name, d.label, d.created_at, d.last_seen_at, d.revoked_at,
      d.session_id::text = (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')
    from public.portable_devices d join public.profiles p on p.id = d.user_id
    where (p_all or d.user_id = auth.uid())
    order by d.revoked_at is not null, d.last_seen_at desc;
end $$;

create or replace function public.portable_device_revoke(p_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare d public.portable_devices;
begin
  select * into d from public.portable_devices where id = p_id for update;
  if d.id is null then raise exception 'Appareil introuvable' using errcode = 'P0002'; end if;
  if d.user_id <> auth.uid() then perform private.require_perm('admin.users'); end if;
  if d.revoked_at is not null then return; end if;
  update public.portable_devices set revoked_at = now(), revoked_by = auth.uid() where id = p_id;
  if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where id = $1' using d.session_id; end if;
  perform private.audit('portable_device_revoke', 'portable_devices', p_id::text, jsonb_build_object('user_id', d.user_id, 'label', d.label), null, 'securite');
end $$;

-- Ouverture de la version portable : appareil reconnu, actif, droits toujours présents.
create or replace function public.portable_ping()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_sid uuid := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid; d public.portable_devices;
begin
  select * into d from public.portable_devices where session_id = v_sid;
  if d.id is null or d.revoked_at is not null then raise exception 'Appareil non reconnu : saisissez un nouveau code' using errcode = '42501'; end if;
  update public.portable_devices set last_seen_at = now() where id = d.id and last_seen_at < now() - interval '1 minute';
  return jsonb_build_object('id', d.id, 'label', d.label);
end $$;
revoke all on function public.portable_devices_list(boolean), public.portable_device_revoke(uuid), public.portable_ping() from public, anon;
grant execute on function public.portable_devices_list(boolean), public.portable_device_revoke(uuid), public.portable_ping() to authenticated;

-- Contrôle avant chaque requête : une session d'appareil portable révoqué, ou dont le compte
-- a perdu l'accès, est refusée immédiatement (sans attendre l'expiration du jeton).
create or replace function private.portable_guard()
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_sid text; d record;
begin
  v_sid := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
  if v_sid is null then return; end if;
  select pd.revoked_at, pd.user_id into d from public.portable_devices pd where pd.session_id = v_sid::uuid;
  if not found then return; end if;
  if d.revoked_at is not null
     or not exists (select 1 from public.profiles p where p.id = d.user_id and p.status = 'approved')
     or not exists (select 1 from private.effective_permissions(d.user_id) e where e.permission_code = 'portable.access') then
    raise exception 'Appareil portable déconnecté' using errcode = '42501', hint = 'PORTABLE_REVOKED';
  end if;
exception when sqlstate '42501' then raise;
  when others then return;
end $$;

create or replace function public.view_as_pre_request()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_hdr text;
  v_target uuid;
  v_real uuid;
  v_claims jsonb;
begin
  perform private.portable_guard();
  -- Ne doit jamais faire échouer une requête ordinaire (sans en-tête d'aperçu).
  begin
    v_hdr := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-view-as';
  exception when others then
    return;
  end;
  if v_hdr is null or v_hdr = '' then return; end if;
  v_real := auth.uid();
  begin
    v_target := v_hdr::uuid;
  exception when others then
    raise exception 'Aperçu terminé : rechargez la page' using errcode = '42501', hint = 'VIEW_AS_ENDED';
  end;
  if v_real is null or not private.has_perm('admin.view_as') or not exists (
      select 1 from public.view_as_sessions s
      where s.viewer_id = v_real and s.target_id = v_target and s.ended_at is null and s.expires_at > now()) then
    raise exception 'Aperçu terminé : rechargez la page' using errcode = '42501', hint = 'VIEW_AS_ENDED';
  end if;
  perform set_config('app.view_as_real', v_real::text, true);
  perform set_config('request.jwt.claim.sub', v_target::text, true);
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if v_claims is not null then
    perform set_config('request.jwt.claims', jsonb_set(v_claims, '{sub}', to_jsonb(v_target::text))::text, true);
  end if;
  perform set_config('transaction_read_only', 'on', true);
end $$;
