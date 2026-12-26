-- =============================================================================
-- 0132 — Approbation par rôle Discord, sans demande d'accès.
-- Une personne qui a un rôle Discord utile (rôle d'un service public ou rôle de
-- dépôt de permis) est approuvée dès que ses rôles sont lus, même sans avoir
-- rempli la demande d'accès ni été rattachée à un service. Elle peut ensuite
-- faire une demande d'accès complémentaire (Préfecture, entreprise, service),
-- traitée par l'administration ; son accès actuel reste inchangé en attendant.
-- =============================================================================
alter table public.profiles
  add column if not exists approved_by_role boolean not null default false,
  add column if not exists extra_kind text check (extra_kind in ('prefecture', 'entreprise', 'service')),
  add column if not exists extra_company text check (extra_company is null or length(extra_company) <= 120),
  add column if not exists extra_note text check (extra_note is null or length(extra_note) <= 500),
  add column if not exists extra_requested_at timestamptz;

-- Nom de l'accès donné par les rôles Discord (service public ou dépôt de permis).
create or replace function private.role_access_name(p_user uuid) returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select b.name from public.profiles p join public.budget_accounts b on b.kind = 'service' and b.active and b.discord_role_id is not null
       and b.discord_role_id = any(p.discord_roles) where p.id = p_user order by b.sort_order limit 1),
    case when private.permis_depot_allowed(p_user) then 'Dépôt de permis' end)
$$;

create or replace function private.role_autoapprove(p_user uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_name text;
begin
  select * into p from public.profiles where id = p_user for update;
  if p.id is null or p.status <> 'pending' then return false; end if;
  v_name := private.role_access_name(p_user);
  if v_name is null then return false; end if;
  update public.profiles set status = 'approved', approved_at = now(), approved_by = null, approved_by_role = true,
    -- Une demande déjà remplie pour un autre accès est conservée comme demande complémentaire.
    extra_kind = case when p.requested_at is not null and coalesce(p.access_kind, '') <> 'service' then p.access_kind end,
    extra_company = case when p.requested_at is not null and coalesce(p.access_kind, '') <> 'service' then p.company_name end,
    extra_note = case when p.requested_at is not null and coalesce(p.access_kind, '') <> 'service' then p.request_note end,
    extra_requested_at = case when p.requested_at is not null and coalesce(p.access_kind, '') <> 'service' then p.requested_at end,
    access_kind = 'service', company_name = coalesce(case when p.access_kind = 'service' then nullif(p.company_name, '') end, v_name),
    rp_name = coalesce(rp_name, discord_username)
  where id = p_user;
  insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
  values (p_user, 'status_changed', 'pending', 'approved', 'Rôle Discord « ' || v_name || ' »', null);
  perform private.audit('account_status', 'profiles', p_user::text, jsonb_build_object('status', 'pending'),
    jsonb_build_object('status', 'approved', 'role', v_name), 'admin', 'Approbation automatique : rôle Discord');
  perform private.notify(p_user, 'compte', 'Votre accès a été approuvé', 'Accès « ' || v_name || ' » grâce à votre rôle Discord.', '/', 'high');
  return true;
end $$;

-- Rôles lus : approbation par rôle en plus des rattachements existants.
create or replace function public.discord_roles_store(p_user uuid, p_discord text, p_roles text[]) returns integer language plpgsql security definer set search_path = '' as $$
declare v_roles text[] := coalesce((select array_agg(distinct r order by r) from unnest(coalesce(p_roles, '{}')) r where r ~ '^[0-9]{5,25}$'), '{}');
begin
  update public.profiles set discord_roles = v_roles, discord_roles_at = now() where id = p_user and discord_id = p_discord;
  if not found then raise exception 'Compte Discord différent du profil' using errcode = '42501'; end if;
  perform private.service_autoapprove(p_discord);
  perform private.role_autoapprove(p_user);
  return cardinality(v_roles);
end $$;

-- Demande d'accès : classique tant que le compte est en attente ; complémentaire
-- pour un compte approuvé par rôle Discord (sans changer son accès actuel).
create or replace function public.request_access(p_first_name text, p_last_name text, p_kind text, p_company text default null, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_first boolean; v_name text;
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if p.id is null then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  if not (p.status = 'pending' or (p.status = 'approved' and p.approved_by_role)) then raise exception 'Votre demande a déjà été traitée' using errcode = '22023'; end if;
  if coalesce(trim(p_first_name), '') = '' or coalesce(trim(p_last_name), '') = '' then raise exception 'Nom et prénom obligatoires' using errcode = '22023'; end if;
  if p_kind not in ('prefecture', 'entreprise', 'service') then raise exception 'Type d''accès invalide' using errcode = '22023'; end if;
  if p_kind in ('entreprise', 'service') and coalesce(trim(p_company), '') = '' then
    raise exception '%', case when p_kind = 'service' then 'Nom du service obligatoire' else 'Nom de l''entreprise obligatoire' end using errcode = '22023';
  end if;
  v_name := initcap(trim(p_first_name)) || ' ' || upper(trim(p_last_name));

  if p.status = 'approved' then
    v_first := p.extra_requested_at is null;
    update public.profiles set first_name = trim(p_first_name), last_name = trim(p_last_name), rp_name = v_name,
      extra_kind = p_kind, extra_company = case when p_kind in ('entreprise', 'service') then left(trim(p_company), 120) end,
      extra_note = left(nullif(trim(coalesce(p_note, '')), ''), 500), extra_requested_at = coalesce(extra_requested_at, now())
    where id = p.id;
    insert into public.access_events(user_id, action, details, actor_id)
    values (p.id, 'assignment_changed', jsonb_build_object('demande_complementaire', jsonb_build_object('prenom', trim(p_first_name), 'nom', trim(p_last_name), 'type', p_kind, 'nom_structure', p_company)), p.id);
    if v_first then
      perform private.notify_perm(case p_kind when 'entreprise' then 'companies.manage' when 'service' then 'budget.manage' else 'admin.users' end, 'compte',
        'Demande d''accès ' || case p_kind when 'prefecture' then 'Préfecture' when 'entreprise' then 'dirigeant' else 'service public' end || ' : ' || v_name
          || coalesce(' (' || nullif(trim(coalesce(p_company, '')), '') || ')', ''),
        'Compte déjà approuvé par son rôle Discord.', '/admin/comptes/' || p.id, 'high', 'profiles', p.id::text, 'extra-request-' || p.id);
    end if;
    return;
  end if;

  v_first := p.requested_at is null;
  update public.profiles set first_name = trim(p_first_name), last_name = trim(p_last_name), rp_name = v_name, access_kind = p_kind,
    company_name = case when p_kind in ('entreprise', 'service') then trim(p_company) end, request_note = nullif(trim(coalesce(p_note, '')), ''),
    requested_at = coalesce(requested_at, now())
  where id = p.id;
  insert into public.access_events(user_id, action, details, actor_id)
  values (p.id, 'assignment_changed', jsonb_build_object('demande', jsonb_build_object('prenom', trim(p_first_name), 'nom', trim(p_last_name), 'type', p_kind, 'nom_structure', p_company)), p.id);
  if v_first then
    if p_kind = 'prefecture' then
      perform private.notify_perm('admin.users', 'compte', 'Demande d''accès Préfecture : ' || v_name, null, '/admin/comptes/' || p.id, 'high', 'profiles', p.id::text, 'request-' || p.id);
    elsif p_kind = 'entreprise' then
      perform private.notify_perm('companies.manage', 'entreprises', 'Demande d''accès dirigeant : ' || trim(p_company) || ' (' || v_name || ')', null,
        '/entreprises?demandes=1', 'high', 'profiles', p.id::text, 'request-' || p.id);
    else
      perform private.notify_perm('budget.manage', 'budget', 'Demande d''accès service public : ' || trim(p_company) || ' (' || v_name || ')', null,
        '/budget?onglet=acces', 'high', 'profiles', p.id::text, 'request-' || p.id);
    end if;
  end if;
end $$;

revoke all on function private.role_access_name(uuid), private.role_autoapprove(uuid) from public, anon, authenticated;
