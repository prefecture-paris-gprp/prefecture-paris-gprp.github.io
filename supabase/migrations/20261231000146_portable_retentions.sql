-- =============================================================================
-- 0146 — Version portable : ouverture aux rôles Discord autorisés pour les
-- rétentions (dépôt de permis), en un seul interrupteur.
-- =============================================================================
alter table public.portable_group_access drop constraint if exists portable_group_access_kind_check;
alter table public.portable_group_access add constraint portable_group_access_kind_check check (kind in ('service', 'entreprise', 'retention'));

create or replace function private.portable_allowed(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.status = 'approved') and (
    exists (select 1 from private.effective_permissions(p_user) e where e.permission_code = 'portable.access')
    or exists (select 1 from private.portable_user_services(p_user) s where private.portable_group_on('service', s))
    or exists (select 1 from private.portable_user_companies(p_user) c where private.portable_group_on('entreprise', c))
    or (private.portable_group_on('retention', null) and private.permis_depot_allowed(p_user)))
$$;

create or replace function public.portable_groups_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('admin.permissions');
  return jsonb_build_object(
    'categories', jsonb_build_object(
      'service', coalesce((select g.enabled from public.portable_group_access g where g.kind = 'service' and g.ref_id is null), false),
      'entreprise', coalesce((select g.enabled from public.portable_group_access g where g.kind = 'entreprise' and g.ref_id is null), false),
      'retention', coalesce((select g.enabled from public.portable_group_access g where g.kind = 'retention' and g.ref_id is null), false)),
    'retention_members', (select count(*) from public.profiles p where p.status = 'approved' and private.permis_depot_allowed(p.id)),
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

create or replace function public.portable_group_set(p_kind text, p_ref uuid, p_enabled boolean)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_old boolean; v_name text;
begin
  perform private.require_perm('admin.permissions');
  if p_kind not in ('service', 'entreprise', 'retention') then raise exception 'Catégorie invalide' using errcode = '22023'; end if;
  if p_kind = 'retention' and p_ref is not null then raise exception 'Les rôles des rétentions se règlent en une fois' using errcode = '22023'; end if;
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
