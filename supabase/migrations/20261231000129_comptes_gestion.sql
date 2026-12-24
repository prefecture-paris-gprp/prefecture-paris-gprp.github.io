-- =============================================================================
-- 0129 — Comptes de gestion (hors RP).
-- Ajoutés par ID Discord par un administrateur : toutes les permissions du site
-- (y compris celles créées plus tard), approbation automatique, mais en dehors
-- du RP : absents de l'annuaire du personnel et des listes de destinataires,
-- jamais destinataires des notifications de travail, sans grade ni service.
-- Seul un administrateur dont les droits ne viennent pas d'un compte de gestion
-- peut ajouter ou retirer un compte de gestion.
-- =============================================================================
create table public.site_managers (
  id uuid primary key default gen_random_uuid(),
  discord_id text not null check (discord_id ~ '^[0-9]{5,25}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  note text check (note is null or length(note) <= 500),
  granted_by_name text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_name text
);
create unique index site_managers_active on public.site_managers(discord_id) where revoked_at is null;
create trigger site_managers_nodelete before delete on public.site_managers for each row execute function private.forbid_delete();
alter table public.site_managers enable row level security;

create or replace function private.is_site_manager(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join public.site_managers m on m.discord_id = p.discord_id and m.revoked_at is null where p.id = p_user)
$$;

-- Toutes les permissions pour un compte de gestion approuvé.
create or replace function private.effective_permissions(p_user uuid)
returns table (permission_code text, source text, source_id uuid)
language sql stable security definer set search_path = '' as $$
  select up.permission_code, 'individuelle', null::uuid from public.user_permissions up
    join public.profiles p on p.id = up.user_id where up.user_id = p_user and p.status = 'approved'
  union all
  select gp.permission_code, 'grade', g.id from public.profiles p join public.grades g on g.id = p.grade_id and g.removed_at is null
    join public.grade_permissions gp on gp.grade_id = g.id where p.id = p_user and p.status = 'approved'
  union all
  select sp.permission_code, 'service', s.id from public.profiles p join public.services s on s.id = p.service_id and s.removed_at is null
    join public.service_permissions sp on sp.service_id = s.id where p.id = p_user and p.status = 'approved'
  union all
  select pm.code, 'gestion', null::uuid from public.permissions pm
    where exists (select 1 from public.profiles p where p.id = p_user and p.status = 'approved') and private.is_site_manager(p_user)
$$;

-- Personnel de la Préfecture : un compte de gestion ne l'est que pour lui-même
-- (accès aux pages), pas aux yeux des autres (annuaire, destinataires, alertes).
create or replace function private.is_prefecture_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when private.is_site_manager(p_user) then
    p_user = auth.uid() and exists (select 1 from public.profiles p where p.id = p_user and p.status = 'approved')
  else exists (
    select 1 from public.profiles p where p.id = p_user and p.status = 'approved'
      and (p.grade_id is not null or p.service_id is not null
           or exists (select 1 from public.user_permissions up where up.user_id = p.id)
           or (coalesce(p.access_kind, 'prefecture') = 'prefecture'
               and not exists (select 1 from public.company_access a where a.discord_id = p.discord_id and a.revoked_at is null)
               and not exists (select 1 from public.budget_account_members m where m.discord_id = p.discord_id and m.revoked_at is null)
               and not exists (select 1 from public.convoy_agents g where g.discord_id = p.discord_id and g.revoked_at is null))))
  end
$$;

-- Administrateur « réel » (droit admin.permissions hors compte de gestion).
create or replace function private.require_owner_admin() returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.effective_permissions(auth.uid()) e where e.permission_code = 'admin.permissions' and e.source <> 'gestion') then
    raise exception 'Réservé aux administrateurs (hors comptes de gestion)' using errcode = '42501';
  end if;
end $$;

create policy site_managers_read on public.site_managers for select to authenticated using (private.has_perm('admin.permissions'));
grant select on public.site_managers to authenticated;

-- Approbation automatique d'un compte de gestion (dès son inscription ou son ajout).
create or replace function private.manager_autoapprove(p_discord text) returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in select p.id from public.profiles p where p.discord_id = p_discord and p.status = 'pending'
    and exists (select 1 from public.site_managers m where m.discord_id = p_discord and m.revoked_at is null) for update of p
  loop
    update public.profiles set status = 'approved', approved_at = now(), approved_by = auth.uid(),
      access_kind = coalesce(access_kind, 'prefecture'), requested_at = coalesce(requested_at, now()) where id = r.id;
    insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
    values (r.id, 'status_changed', 'pending', 'approved', 'Compte de gestion', auth.uid());
    perform private.audit('account_status', 'profiles', r.id::text, jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', 'approved', 'gestion', true), 'admin', 'Approbation automatique : compte de gestion');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function private.profile_manager_autoapprove() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' and new.discord_id is not null then perform private.manager_autoapprove(new.discord_id); end if;
  return null;
end $$;
create trigger profile_manager_autoapprove after insert or update of discord_id, access_kind, requested_at on public.profiles
  for each row when (new.status = 'pending' and new.discord_id is not null) execute function private.profile_manager_autoapprove();

create or replace function public.site_manager_add(p_discord text, p_name text, p_note text default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_d text := trim(coalesce(p_discord, '')); v_n text := trim(coalesce(p_name, ''));
begin
  perform private.require_owner_admin();
  if v_d !~ '^[0-9]{5,25}$' then raise exception 'ID Discord invalide (chiffres uniquement)' using errcode = '22023'; end if;
  if length(v_n) < 2 then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if exists (select 1 from public.site_managers where discord_id = v_d and revoked_at is null) then raise exception 'Ce compte de gestion existe déjà' using errcode = '23505'; end if;
  insert into public.site_managers(discord_id, name, note, granted_by_name) values (v_d, left(v_n, 120), nullif(left(trim(coalesce(p_note, '')), 500), ''), private.actor_name())
  returning id into v_id;
  perform private.manager_autoapprove(v_d);
  perform private.audit('site_manager_add', 'site_managers', v_id::text, null, jsonb_build_object('discord', v_d, 'nom', v_n), 'admin');
  return v_id;
end $$;

create or replace function public.site_manager_revoke(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare m public.site_managers;
begin
  perform private.require_owner_admin();
  select * into m from public.site_managers where id = p_id for update;
  if m.id is null or m.revoked_at is not null then raise exception 'Compte de gestion introuvable' using errcode = 'P0002'; end if;
  update public.site_managers set revoked_at = now(), revoked_by_name = private.actor_name() where id = p_id;
  perform private.audit('site_manager_revoke', 'site_managers', p_id::text, jsonb_build_object('discord', m.discord_id), null, 'admin', nullif(trim(coalesce(p_reason, '')), ''));
end $$;

-- Liste pour l'administration (avec le compte du site s'il existe).
create or replace function public.site_managers_list() returns table(id uuid, discord_id text, name text, note text, granted_by_name text, created_at timestamptz,
  profile_id uuid, profile_status text, discord_username text, can_edit boolean) language plpgsql stable security definer set search_path = '' as $$
declare v_edit boolean := exists (select 1 from private.effective_permissions(auth.uid()) e where e.permission_code = 'admin.permissions' and e.source <> 'gestion');
begin
  perform private.require_perm('admin.permissions');
  return query select m.id, m.discord_id, m.name, m.note, m.granted_by_name, m.created_at, p.id, p.status::text, p.discord_username, v_edit
  from public.site_managers m left join public.profiles p on p.discord_id = m.discord_id
  where m.revoked_at is null order by m.created_at;
end $$;

-- Pour le site : le compte connecté est-il un compte de gestion ?
create or replace function public.site_manager_me() returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_site_manager(auth.uid())
$$;

revoke all on function private.is_site_manager(uuid), private.require_owner_admin(), private.manager_autoapprove(text), private.profile_manager_autoapprove() from public, anon, authenticated;
revoke all on function public.site_manager_add(text, text, text), public.site_manager_revoke(uuid, text), public.site_managers_list(), public.site_manager_me() from public, anon;
grant execute on function public.site_manager_add(text, text, text), public.site_manager_revoke(uuid, text), public.site_managers_list(), public.site_manager_me() to authenticated;
