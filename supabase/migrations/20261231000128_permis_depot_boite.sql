-- =============================================================================
-- 0128 — Dépôt de permis dans la boîte aux lettres de la Préfecture.
-- Hors Préfecture, les permis sont déposés dans la boîte aux lettres. Une
-- personne qui a l'un des rôles Discord autorisés (serveur et rôles configurés
-- dans « permis.depot ») déclare le dépôt : permis trouvé, ou rétention avec
-- son motif. Le dépôt arrive « en attente » chez la Préfecture, qui le récupère
-- dans la boîte (casier), puis le traite comme une rétention.
-- =============================================================================
alter table public.permis_retentions
  add column if not exists origin text not null default 'prefecture' check (origin in ('prefecture', 'boite')),
  add column if not exists depot_motif text check (depot_motif in ('trouve', 'retention')),
  add column if not exists received_at timestamptz,
  add column if not exists received_by_name text;
alter table public.permis_retentions add constraint permis_depot_motif_chk check ((origin = 'boite') = (depot_motif is not null));

-- Rôles autorisés à déclarer un dépôt.
create or replace function private.permis_depot_allowed(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p, jsonb_array_elements_text(coalesce(private.setting('permis.depot') -> 'role_ids', '[]'::jsonb)) r
    where p.id = p_user and p.status in ('pending', 'approved') and r = any(p.discord_roles))
$$;

create or replace function public.permis_depot_me() returns boolean language sql stable security definer set search_path = '' as $$
  select private.permis_depot_allowed(auth.uid())
$$;

create or replace function public.permis_depot_config() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('permis.decide');
  return jsonb_build_object('guild_id', nullif(private.setting('permis.depot') ->> 'guild_id', ''),
    'role_ids', coalesce(private.setting('permis.depot') -> 'role_ids', '[]'::jsonb));
end $$;

create or replace function public.permis_depot_config_save(p_guild text, p_roles text[]) returns void language plpgsql security definer set search_path = '' as $$
declare v_guild text := nullif(trim(coalesce(p_guild, '')), ''); v_roles text[];
begin
  perform private.require_perm('permis.decide');
  if v_guild is not null and v_guild !~ '^[0-9]{5,25}$' then raise exception 'ID du serveur invalide (chiffres uniquement)' using errcode = '22023'; end if;
  select coalesce(array_agg(distinct trim(r)), '{}') into v_roles from unnest(coalesce(p_roles, '{}')) r where trim(r) <> '';
  if exists (select 1 from unnest(v_roles) r where r !~ '^[0-9]{5,25}$') then raise exception 'ID de rôle invalide (chiffres uniquement)' using errcode = '22023'; end if;
  if cardinality(v_roles) > 10 then raise exception 'Dix rôles au plus' using errcode = '22023'; end if;
  insert into public.settings_versions(key, version, value, reason, created_by)
  select 'permis.depot', coalesce(max(version), 0) + 1, jsonb_build_object('guild_id', coalesce(v_guild, ''), 'role_ids', to_jsonb(v_roles)),
    'Dépôt de permis : serveur et rôles Discord autorisés', auth.uid()
  from public.settings_versions where key = 'permis.depot';
  perform private.audit('permis_depot_config_save', 'settings', 'permis.depot', null, jsonb_build_object('guild_id', v_guild, 'roles', v_roles), 'permis');
end $$;

-- Déclaration du dépôt.
create or replace function public.permis_depot_create(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_motif text := p ->> 'motif'; v_name text := private.permis_txt(p ->> 'holder_name', 120);
  v_facts text := private.permis_txt(p ->> 'facts', 4000); v_inf text := coalesce(nullif(p ->> 'infraction', ''), 'autre'); v_photo text := nullif(p ->> 'photo_path', '');
  v_ref text;
begin
  if not private.permis_depot_allowed(auth.uid()) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if v_motif is null or v_motif not in ('trouve', 'retention') then raise exception 'Motif du dépôt obligatoire (permis trouvé ou rétention)' using errcode = '22023'; end if;
  if v_name is null or length(v_name) < 2 then raise exception 'Nom inscrit sur le permis obligatoire' using errcode = '22023'; end if;
  if v_motif = 'retention' then
    if v_facts is null or length(v_facts) < 3 then raise exception 'Indiquez le motif de la rétention' using errcode = '22023'; end if;
    if v_inf not in ('alcool', 'stupefiants', 'exces_vitesse', 'refus_obtemperer', 'delit_fuite', 'conduite_dangereuse', 'telephone', 'autre') then
      raise exception 'Infraction invalide' using errcode = '22023';
    end if;
  else
    v_inf := 'autre';
    v_facts := coalesce(v_facts, 'Permis trouvé');
  end if;
  if v_photo is not null and v_photo !~ '^[0-9a-f-]{36}\.jpg$' then raise exception 'Photo invalide' using errcode = '22023'; end if;
  v_ref := private.new_ref('PC');
  insert into public.permis_retentions(ref, origin, depot_motif, holder_name, permit_number, photo_path, retained_at, place, service, officer,
    infraction, facts, created_by, created_by_name)
  values (v_ref, 'boite', v_motif, v_name, private.permis_txt(p ->> 'permit_number', 40), v_photo, now(), private.permis_txt(p ->> 'place', 200),
    private.permis_txt(p ->> 'service', 120), private.actor_name(), v_inf, v_facts, auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('permis_depot_create', 'permis_retentions', v_id::text, null, jsonb_build_object('titulaire', v_name, 'motif', v_motif), 'permis');
  perform private.notify_perm('permis.decide', 'permis', 'Permis déposé dans la boîte aux lettres — ' || v_ref,
    case v_motif when 'trouve' then 'Permis trouvé' else 'Rétention' end || ' : ' || v_name || ' (déposé par ' || coalesce(private.actor_name(), '?') || ')',
    '/permis', 'normal', 'permis_retentions', v_id::text, 'permis-depot-' || v_id);
  return v_id;
end $$;

-- Récupération dans la boîte aux lettres par la Préfecture (casier facultatif).
create or replace function public.permis_depot_receive(p_id uuid, p_locker text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions;
begin
  if not private.has_any_perm(array['permis.write', 'permis.decide']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null or r.origin <> 'boite' then raise exception 'Dépôt introuvable' using errcode = 'P0002'; end if;
  if r.received_at is not null then raise exception 'Ce permis est déjà récupéré' using errcode = '22023'; end if;
  update public.permis_retentions set received_at = now(), received_by_name = private.actor_name(),
    locker = coalesce(private.permis_txt(p_locker, 60), locker), updated_at = now() where id = p_id;
  perform private.audit('permis_depot_receive', 'permis_retentions', p_id::text, null, jsonb_build_object('casier', private.permis_txt(p_locker, 60)), 'permis');
  if r.created_by is not null then
    perform private.notify(r.created_by, 'permis', 'Permis récupéré par la Préfecture', r.holder_name || ' — ' || r.ref, '/permis/depot', 'low');
  end if;
end $$;

-- Lecture : habilités Préfecture, et le déclarant pour ses propres dépôts.
drop policy if exists permis_retentions_read on public.permis_retentions;
create policy permis_retentions_read on public.permis_retentions for select to authenticated
  using (private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide']) or (origin = 'boite' and created_by = auth.uid()));

-- Photo du permis déposée par le déclarant.
drop policy if exists permis_photos_insert on storage.objects;
create policy permis_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'permis-photos' and (private.has_perm('permis.write') or private.permis_depot_allowed(auth.uid())) and name ~ '^[0-9a-f-]{36}\.jpg$');
drop policy if exists permis_photos_read on storage.objects;
create policy permis_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'permis-photos' and (private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide'])
    or exists (select 1 from public.permis_retentions x where x.photo_path = storage.objects.name and x.origin = 'boite' and x.created_by = auth.uid())));

-- Approbation automatique : rôle de dépôt de permis.
create or replace function private.service_autoapprove(p_discord text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select p.id,
           coalesce((select b.name from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
             where m.discord_id = p.discord_id and m.revoked_at is null and b.active order by m.created_at limit 1),
             (select b.name from public.radiation_access x join public.budget_accounts b on b.id = x.account_id
             where x.discord_id = p.discord_id and x.revoked_at is null and b.active order by x.created_at limit 1),
             (select b.name from public.budget_accounts b where b.kind = 'service' and b.active and b.discord_role_id is not null
             and b.discord_role_id = any(p.discord_roles) order by b.sort_order limit 1),
             case when private.permis_depot_allowed(p.id) then 'Dépôt de permis' end) as service
    from public.profiles p
    where p.discord_id = p_discord and p.status = 'pending' and p.access_kind = 'service'
    for update of p
  loop
    continue when r.service is null;
    update public.profiles set status = 'approved', approved_at = now(), approved_by = auth.uid(),
      company_name = coalesce(nullif(company_name, ''), r.service)
    where id = r.id;
    insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
    values (r.id, 'status_changed', 'pending', 'approved', 'Rattachement au service public « ' || r.service || ' »', auth.uid());
    perform private.audit('account_status', 'profiles', r.id::text, jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', 'approved', 'service', r.service), 'admin', 'Approbation automatique : rattachement au service public');
    perform private.notify(r.id, 'compte', 'Votre accès a été approuvé', 'Vous avez accès à l''espace « ' || r.service || ' ».', '/', 'high');
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function private.permis_depot_allowed(uuid) from public, anon, authenticated;
grant execute on function private.permis_depot_allowed(uuid) to authenticated;
revoke all on function public.permis_depot_me(), public.permis_depot_config(), public.permis_depot_config_save(text, text[]),
  public.permis_depot_create(jsonb), public.permis_depot_receive(uuid, text) from public, anon;
grant execute on function public.permis_depot_me(), public.permis_depot_config(), public.permis_depot_config_save(text, text[]),
  public.permis_depot_create(jsonb), public.permis_depot_receive(uuid, text) to authenticated;
