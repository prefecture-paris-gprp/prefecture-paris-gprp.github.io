-- =============================================================================
-- 0134 — Retrait du rôle Discord.
-- Un compte approuvé uniquement grâce à son rôle Discord repasse en attente
-- (page de demande d'accès) dès que ses rôles relus ne lui donnent plus d'accès,
-- sauf s'il a reçu entre-temps un autre accès (service public, accès radiations,
-- entreprise, association, collecteur, grade, service, permissions, gestion).
-- =============================================================================
create or replace function private.role_autorevoke(p_user uuid) returns boolean language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_old text;
begin
  select * into p from public.profiles where id = p_user for update;
  if p.id is null or p.status <> 'approved' or not p.approved_by_role then return false; end if;
  if private.role_access_name(p_user) is not null then return false; end if;
  if p.grade_id is not null or p.service_id is not null
    or exists (select 1 from public.user_permissions where user_id = p_user)
    or exists (select 1 from public.budget_account_members where discord_id = p.discord_id and revoked_at is null)
    or exists (select 1 from public.radiation_access where discord_id = p.discord_id and revoked_at is null)
    or exists (select 1 from public.company_access where discord_id = p.discord_id and revoked_at is null)
    or exists (select 1 from public.association_access where discord_id = p.discord_id and revoked_at is null)
    or exists (select 1 from public.convoy_agents where discord_id = p.discord_id and revoked_at is null)
    or exists (select 1 from public.site_managers where discord_id = p.discord_id and revoked_at is null) then
    return false;
  end if;
  v_old := p.company_name;
  update public.profiles set status = 'pending', approved_by_role = false, approved_at = null, approved_by = null,
    access_kind = null, company_name = null, requested_at = null, request_note = null
  where id = p_user;
  insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
  values (p_user, 'status_changed', 'approved', 'pending', 'Rôle Discord retiré (« ' || coalesce(v_old, '?') || ' »)', null);
  perform private.audit('account_status', 'profiles', p_user::text, jsonb_build_object('status', 'approved', 'role', v_old),
    jsonb_build_object('status', 'pending'), 'admin', 'Rôle Discord retiré');
  return true;
end $$;

create or replace function public.discord_roles_store(p_user uuid, p_discord text, p_roles text[]) returns integer language plpgsql security definer set search_path = '' as $$
declare v_roles text[] := coalesce((select array_agg(distinct r order by r) from unnest(coalesce(p_roles, '{}')) r where r ~ '^[0-9]{5,25}$'), '{}');
begin
  update public.profiles set discord_roles = v_roles, discord_roles_at = now() where id = p_user and discord_id = p_discord;
  if not found then raise exception 'Compte Discord différent du profil' using errcode = '42501'; end if;
  perform private.service_autoapprove(p_discord);
  perform private.role_autoapprove(p_user);
  perform private.role_autorevoke(p_user);
  return cardinality(v_roles);
end $$;

revoke all on function private.role_autorevoke(uuid) from public, anon, authenticated;

-- Les rôles sont maintenant relus régulièrement : pas de ligne de journal
-- identique à la précédente du même compte dans les 24 heures.
create or replace function public.discord_roles_log_add(p_user uuid, p_outcome text, p_detail text default null) returns void language plpgsql security definer set search_path = '' as $$
declare l public.discord_roles_log;
begin
  select * into l from public.discord_roles_log where user_id = p_user and source = 'fonction' order by at desc limit 1;
  if l.id is not null and l.outcome = left(coalesce(p_outcome, '?'), 300) and l.detail is not distinct from left(p_detail, 1000) and l.at > now() - interval '24 hours' then return; end if;
  insert into public.discord_roles_log(user_id, source, outcome, detail) values (p_user, 'fonction', left(coalesce(p_outcome, '?'), 300), left(p_detail, 1000));
end $$;
