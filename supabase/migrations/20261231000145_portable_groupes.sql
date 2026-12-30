-- =============================================================================
-- 0145 — Version portable : accès par service public et par entreprise.
-- En plus du droit individuel « portable.access », l'accès peut être ouvert à
-- une catégorie entière (tous les services publics, toutes les entreprises) et
-- réglé service par service ou entreprise par entreprise (le réglage précis
-- l'emporte sur celui de la catégorie). Tout changement est journalisé.
-- =============================================================================
create table if not exists public.portable_group_access (
  kind text not null check (kind in ('service', 'entreprise')),
  ref_id uuid,
  enabled boolean not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
create unique index if not exists portable_group_access_key on public.portable_group_access (kind, coalesce(ref_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table public.portable_group_access enable row level security;
revoke all on public.portable_group_access from anon, authenticated;

-- Réglage effectif d'un service ou d'une entreprise (précis, sinon catégorie, sinon fermé).
create or replace function private.portable_group_on(p_kind text, p_ref uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select g.enabled from public.portable_group_access g where g.kind = p_kind and g.ref_id = p_ref),
                  (select g.enabled from public.portable_group_access g where g.kind = p_kind and g.ref_id is null), false)
$$;

-- Services publics (comptes de type service) dont la personne est membre ou porte le rôle Discord.
create or replace function private.portable_user_services(p_user uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select a.id from public.budget_accounts a join public.profiles p on p.id = p_user
  where a.active and a.kind = 'service' and (
    exists (select 1 from public.budget_account_members m where m.account_id = a.id and m.discord_id = p.discord_id and m.revoked_at is null)
    or (a.discord_role_id is not null and a.discord_role_id = any(p.discord_roles)))
$$;

-- Entreprises actives dont la personne est dirigeante ou a un accès en cours.
create or replace function private.portable_user_companies(p_user uuid)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select c.id from public.companies c join public.profiles p on p.id = p_user
  where c.active and p.discord_id is not null and (
    exists (select 1 from public.company_leaders l where l.company_id = c.id and l.discord_id = p.discord_id and l.ended_at is null)
    or exists (select 1 from public.company_access x where x.company_id = c.id and x.discord_id = p.discord_id and not x.suspended
               and x.revoked_at is null and x.valid_from <= now() and (x.valid_until is null or x.valid_until > now())))
$$;

create or replace function private.portable_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.status = 'approved') and (
    exists (select 1 from private.effective_permissions(p_user) e where e.permission_code = 'portable.access')
    or exists (select 1 from private.portable_user_services(p_user) s where private.portable_group_on('service', s))
    or exists (select 1 from private.portable_user_companies(p_user) c where private.portable_group_on('entreprise', c)))
$$;

-- Ce que la personne connectée peut faire avec la version portable (carte de Mon espace, application).
create or replace function public.portable_my_access()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_perm boolean;
begin
  if v_uid is null then return jsonb_build_object('allowed', false); end if;
  v_perm := exists (select 1 from private.effective_permissions(v_uid) e where e.permission_code = 'portable.access');
  return jsonb_build_object('allowed', private.portable_allowed(v_uid),
    'companies', coalesce((select jsonb_agg(c) from private.portable_user_companies(v_uid) c where v_perm or private.portable_group_on('entreprise', c)), '[]'::jsonb));
end $$;
revoke all on function public.portable_my_access() from public, anon;
grant execute on function public.portable_my_access() to authenticated;

-- Administration : catégories, services publics et entreprises avec leur réglage.
create or replace function public.portable_groups_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('admin.permissions');
  return jsonb_build_object(
    'categories', jsonb_build_object(
      'service', coalesce((select g.enabled from public.portable_group_access g where g.kind = 'service' and g.ref_id is null), false),
      'entreprise', coalesce((select g.enabled from public.portable_group_access g where g.kind = 'entreprise' and g.ref_id is null), false)),
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name,
        'override', (select g.enabled from public.portable_group_access g where g.kind = 'service' and g.ref_id = a.id),
        'members', (select count(*) from public.budget_account_members m where m.account_id = a.id and m.revoked_at is null)) order by a.sort_order, a.name)
      from public.budget_accounts a where a.active and a.kind = 'service'), '[]'::jsonb),
    'companies', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'override', (select g.enabled from public.portable_group_access g where g.kind = 'entreprise' and g.ref_id = c.id),
        'members', (select count(*) from public.company_leaders l where l.company_id = c.id and l.ended_at is null)
                 + (select count(*) from public.company_access x where x.company_id = c.id and x.revoked_at is null and not x.suspended and (x.valid_until is null or x.valid_until > now())))
        order by c.name)
      from public.companies c where c.active), '[]'::jsonb));
end $$;

-- p_ref null : réglage de la catégorie. p_enabled null : le service ou l'entreprise suit la catégorie.
create or replace function public.portable_group_set(p_kind text, p_ref uuid, p_enabled boolean)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_old boolean; v_name text;
begin
  perform private.require_perm('admin.permissions');
  if p_kind not in ('service', 'entreprise') then raise exception 'Catégorie invalide' using errcode = '22023'; end if;
  if p_ref is null and p_enabled is null then raise exception 'Réglage de catégorie : activé ou désactivé' using errcode = '22023'; end if;
  if p_ref is not null then
    v_name := case p_kind when 'service' then (select a.name from public.budget_accounts a where a.id = p_ref and a.kind = 'service')
                          else (select c.name from public.companies c where c.id = p_ref) end;
    if v_name is null then raise exception 'Service ou entreprise introuvable' using errcode = '22023'; end if;
  end if;
  select g.enabled into v_old from public.portable_group_access g where g.kind = p_kind and g.ref_id is not distinct from p_ref;
  delete from public.portable_group_access g where g.kind = p_kind and g.ref_id is not distinct from p_ref;
  if p_enabled is not null then
    insert into public.portable_group_access(kind, ref_id, enabled, updated_by) values (p_kind, p_ref, p_enabled, auth.uid());
  end if;
  perform private.audit('portable_group_set', 'portable_group_access', coalesce(p_ref::text, p_kind),
    jsonb_build_object('enabled', v_old), jsonb_build_object('kind', p_kind, 'name', coalesce(v_name, 'catégorie'), 'enabled', p_enabled), 'securite');
end $$;
revoke all on function public.portable_groups_list(), public.portable_group_set(text, uuid, boolean) from public, anon;
grant execute on function public.portable_groups_list(), public.portable_group_set(text, uuid, boolean) to authenticated;

create or replace function public.portable_code_create(p_uses int default 1, p_hours int default 0)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_code text := ''; v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v_exp timestamptz; b bytea;
begin
  if not private.portable_allowed(v_uid) then raise exception 'Accès à la version portable non autorisé' using errcode = '42501'; end if;
  if current_setting('app.view_as_real', true) is not null and current_setting('app.view_as_real', true) <> '' then
    raise exception 'Impossible en aperçu' using errcode = '42501';
  end if;
  if p_uses is null or p_uses not between 1 and 20 then raise exception 'Nombre d''utilisations : 1 à 20' using errcode = '22023'; end if;
  if p_hours is null or p_hours not in (0, 1, 24, 168) then raise exception 'Durée de validité invalide' using errcode = '22023'; end if;
  v_exp := now() + case when p_hours = 0 then interval '10 minutes' else make_interval(hours => p_hours) end;
  b := uuid_send(gen_random_uuid());
  for i in 0..7 loop v_code := v_code || substr(v_alpha, 1 + (get_byte(b, i) % 32), 1); end loop;
  update public.portable_codes set used_at = now() where user_id = v_uid and used_at is null;
  insert into public.portable_codes(code_hash, user_id, expires_at, max_uses) values (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), v_uid, v_exp, p_uses);
  perform private.audit('portable_code_create', 'portable_codes', v_uid::text, null, jsonb_build_object('expires_at', v_exp, 'max_uses', p_uses), 'securite');
  return jsonb_build_object('code', v_code, 'expires_at', v_exp, 'max_uses', p_uses);
end $$;

create or replace function public.portable_pair_claim(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.portable_codes; v_email text; v_ok boolean;
begin
  if (select count(*) from public.portable_pair_failures where at > now() - interval '5 minutes') >= 30 then
    raise exception 'Trop de tentatives : réessayez dans quelques minutes' using errcode = '42501';
  end if;
  select * into c from public.portable_codes
  where code_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex') for update;
  if c.code_hash is null or c.used_at is not null or c.expires_at < now() or c.uses >= c.max_uses then
    insert into public.portable_pair_failures default values;
    delete from public.portable_pair_failures where at < now() - interval '1 hour';
    raise exception 'Code invalide ou expiré : générez-en un nouveau sur le site' using errcode = '22023';
  end if;
  update public.portable_codes set uses = uses + 1, used_at = case when uses + 1 >= max_uses then now() end where code_hash = c.code_hash;
  v_ok := private.portable_allowed(c.user_id);
  if not v_ok then raise exception 'Accès à la version portable non autorisé pour ce compte' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = c.user_id;
  return jsonb_build_object('user_id', c.user_id, 'email', v_email);
end $$;

create or replace function private.portable_guard()
returns void language plpgsql stable security definer set search_path = '' as $$
declare v_sid text; d record;
begin
  v_sid := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
  if v_sid is null then return; end if;
  select pd.revoked_at, pd.user_id into d from public.portable_devices pd where pd.session_id = v_sid::uuid;
  if not found then return; end if;
  if d.revoked_at is not null
     or not private.portable_allowed(d.user_id) then
    raise exception 'Appareil portable déconnecté' using errcode = '42501', hint = 'PORTABLE_REVOKED';
  end if;
exception when sqlstate '42501' then raise;
  when others then return;
end $$;
