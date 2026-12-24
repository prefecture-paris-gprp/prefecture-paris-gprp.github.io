-- =============================================================================
-- 0130 — Comptes de gestion : bascule « Administrateur » / « RP ».
-- Le compte de gestion choisit lui-même son mode. En mode administrateur :
-- toutes les permissions, hors RP. En mode RP : son compte habituel (grade,
-- service, permissions individuelles), visible normalement par les autres.
-- =============================================================================
alter table public.site_managers add column if not exists mode text not null default 'admin' check (mode in ('admin', 'rp'));

-- Gestion active = compte de gestion en mode administrateur.
create or replace function private.is_site_manager(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p join public.site_managers m on m.discord_id = p.discord_id and m.revoked_at is null and m.mode = 'admin'
    where p.id = p_user)
$$;

drop function if exists public.site_manager_me();
create function public.site_manager_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select (select jsonb_build_object('mode', m.mode) from public.profiles p join public.site_managers m on m.discord_id = p.discord_id and m.revoked_at is null
    where p.id = auth.uid() and p.status = 'approved')
$$;

create or replace function public.site_manager_set_mode(p_mode text) returns void language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if p_mode not in ('admin', 'rp') then raise exception 'Mode invalide' using errcode = '22023'; end if;
  select m.id into v_id from public.profiles p join public.site_managers m on m.discord_id = p.discord_id and m.revoked_at is null
    where p.id = auth.uid() and p.status = 'approved' for update of m;
  if v_id is null then raise exception 'Réservé aux comptes de gestion' using errcode = '42501'; end if;
  update public.site_managers set mode = p_mode where id = v_id;
  perform private.audit('site_manager_mode', 'site_managers', v_id::text, null, jsonb_build_object('mode', p_mode), 'admin');
end $$;

drop function if exists public.site_managers_list();
create function public.site_managers_list() returns table(id uuid, discord_id text, name text, note text, granted_by_name text, created_at timestamptz,
  profile_id uuid, profile_status text, discord_username text, mode text, can_edit boolean) language plpgsql stable security definer set search_path = '' as $$
declare v_edit boolean := exists (select 1 from private.effective_permissions(auth.uid()) e where e.permission_code = 'admin.permissions' and e.source <> 'gestion');
begin
  perform private.require_perm('admin.permissions');
  return query select m.id, m.discord_id, m.name, m.note, m.granted_by_name, m.created_at, p.id, p.status::text, p.discord_username, m.mode, v_edit
  from public.site_managers m left join public.profiles p on p.discord_id = m.discord_id
  where m.revoked_at is null order by m.created_at;
end $$;

revoke all on function public.site_manager_me(), public.site_manager_set_mode(text), public.site_managers_list() from public, anon;
grant execute on function public.site_manager_me(), public.site_manager_set_mode(text), public.site_managers_list() to authenticated;
