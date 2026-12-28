-- =============================================================================
-- 0135 — Doublons de rétention de permis.
-- Une fiche en double (souvent un dépôt dans la boîte d'un permis déjà enregistré)
-- est rattachée à la fiche principale : elle en reprend et en suit la décision
-- (suspension, levée, annulation), si bien que le déclarant voit le bon statut.
-- Les fiches rattachées sont masquées de la liste de la Préfecture.
-- =============================================================================
alter table public.permis_retentions
  add column if not exists merged_into uuid references public.permis_retentions(id),
  add column if not exists merged_ref text,
  add column if not exists merged_at timestamptz,
  add column if not exists merged_by_name text;
alter table public.permis_retentions drop constraint if exists permis_merged_not_self;
alter table public.permis_retentions add constraint permis_merged_not_self check (merged_into is distinct from id);
create index if not exists permis_retentions_merged on public.permis_retentions (merged_into) where merged_into is not null;

create or replace function private.permis_norm(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- Recopie la décision de la fiche principale sur ses fiches rattachées.
create or replace function private.permis_sync_merged(p_target uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.permis_retentions;
begin
  select * into t from public.permis_retentions where id = p_target;
  if t.id is null then return; end if;
  perform set_config('app.permis_sync', '1', true);
  update public.permis_retentions c set status = t.status, decision = t.decision, suspension_amount = t.suspension_amount, suspension_unit = t.suspension_unit,
    suspension_start = t.suspension_start, suspension_end = t.suspension_end, decision_reasons = t.decision_reasons, decided_at = t.decided_at,
    decided_by = t.decided_by, decided_by_name = t.decided_by_name, lifted_at = t.lifted_at, lifted_by_name = t.lifted_by_name, lift_reason = t.lift_reason,
    merged_ref = t.ref, updated_at = now()
  where c.merged_into = p_target;
  perform set_config('app.permis_sync', '0', true);
end $$;

create or replace function private.permis_retentions_sync_trg() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.merged_into is null then perform private.permis_sync_merged(new.id); end if;
  return null;
end $$;
drop trigger if exists permis_retentions_sync on public.permis_retentions;
create trigger permis_retentions_sync after update of status, decision, suspension_end, lifted_at, decision_reasons, ref on public.permis_retentions
  for each row when (new.merged_into is null) execute function private.permis_retentions_sync_trg();

-- Une fiche rattachée ne se décide plus elle-même (seule la réception physique reste possible).
create or replace function private.permis_retentions_guard_trg() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.merged_into is not null and coalesce(current_setting('app.permis_sync', true), '0') <> '1'
    and (new.status, new.decision, new.suspension_end, new.lifted_at) is distinct from (old.status, old.decision, old.suspension_end, old.lifted_at) then
    raise exception 'Fiche rattachée à %, à traiter sur la fiche principale', old.merged_ref using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists permis_retentions_guard on public.permis_retentions;
create trigger permis_retentions_guard before update on public.permis_retentions for each row execute function private.permis_retentions_guard_trg();

create or replace function private.permis_merge_do(p_dup uuid, p_target uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t public.permis_retentions;
begin
  select * into t from public.permis_retentions where id = p_target;
  update public.permis_retentions set merged_into = p_target, merged_ref = t.ref, merged_at = now(), merged_by_name = coalesce(private.actor_name(), 'Automatique')
  where id = p_dup;
  -- Les fiches déjà rattachées au doublon suivent la nouvelle fiche principale.
  update public.permis_retentions set merged_into = p_target, merged_ref = t.ref where merged_into = p_dup;
  perform private.permis_sync_merged(p_target);
end $$;

create or replace function public.permis_merge(p_dup uuid, p_target uuid) returns void language plpgsql security definer set search_path = '' as $$
declare d public.permis_retentions; t public.permis_retentions;
begin
  perform private.require_perm('permis.decide');
  select * into d from public.permis_retentions where id = p_dup for update;
  select * into t from public.permis_retentions where id = p_target for update;
  if d.id is null or t.id is null then raise exception 'Fiche introuvable' using errcode = 'P0002'; end if;
  if d.id = t.id then raise exception 'Choisissez deux fiches différentes' using errcode = '22023'; end if;
  if t.merged_into is not null then raise exception 'La fiche principale est elle-même rattachée à %', t.merged_ref using errcode = '22023'; end if;
  if d.merged_into is not null then raise exception 'Fiche déjà rattachée à %', d.merged_ref using errcode = '22023'; end if;
  perform private.permis_merge_do(p_dup, p_target);
  perform private.audit('permis_merge', 'permis_retentions', p_dup::text, jsonb_build_object('ref', d.ref, 'statut', d.status, 'decision', d.decision),
    jsonb_build_object('rattachee_a', t.ref), 'permis', 'Doublon rassemblé');
end $$;

create or replace function public.permis_unmerge(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare d public.permis_retentions;
begin
  perform private.require_perm('permis.decide');
  select * into d from public.permis_retentions where id = p_id for update;
  if d.id is null or d.merged_into is null then raise exception 'Fiche non rattachée' using errcode = '22023'; end if;
  update public.permis_retentions set merged_into = null, merged_ref = null, merged_at = null, merged_by_name = null where id = p_id;
  perform private.audit('permis_unmerge', 'permis_retentions', p_id::text, jsonb_build_object('rattachee_a', d.merged_ref), null, 'permis', 'Rattachement annulé');
end $$;

revoke all on function private.permis_sync_merged(uuid), private.permis_merge_do(uuid, uuid) from public, anon, authenticated;
revoke all on function public.permis_merge(uuid, uuid), public.permis_unmerge(uuid) from public, anon;
grant execute on function public.permis_merge(uuid, uuid), public.permis_unmerge(uuid) to authenticated;

-- Déclaration du dépôt.
create or replace function public.permis_depot_create(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_motif text := p ->> 'motif'; v_name text := private.permis_txt(p ->> 'holder_name', 120);
  v_facts text := private.permis_txt(p ->> 'facts', 4000); v_inf text := coalesce(nullif(p ->> 'infraction', ''), 'autre'); v_photo text := nullif(p ->> 'photo_path', '');
  v_ref text; v_num text := private.permis_txt(p ->> 'permit_number', 40); v_target uuid; v_tref text;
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
  values (v_ref, 'boite', v_motif, v_name, v_num, v_photo, now(), private.permis_txt(p ->> 'place', 200),
    coalesce(private.permis_txt(p ->> 'service', 120), (select nullif(company_name, '') from public.profiles where id = auth.uid())),
    (select coalesce(nullif(external_grade, '') || ' ', '') || coalesce(rp_name, discord_username) from public.profiles where id = auth.uid()), v_inf, v_facts, auth.uid(), private.actor_name())
  returning id into v_id;
  -- Même numéro de permis déjà en cours (en attente ou suspendu) : rattachement automatique.
  select id, ref into v_target, v_tref from public.permis_retentions
  where v_num is not null and id <> v_id and merged_into is null and private.permis_norm(permit_number) = private.permis_norm(v_num)
    and (status = 'en_attente' or (decision = 'suspension' and lifted_at is null and suspension_end > now()))
  order by (status = 'traitee') desc, created_at limit 1;
  if v_target is not null then perform private.permis_merge_do(v_id, v_target); end if;
  perform private.audit('permis_depot_create', 'permis_retentions', v_id::text, null, jsonb_build_object('titulaire', v_name, 'motif', v_motif), 'permis');
  perform private.notify_perm('permis.decide', 'permis', 'Permis déposé dans la boîte aux lettres — ' || v_ref,
    case v_motif when 'trouve' then 'Permis trouvé' else 'Rétention' end || ' : ' || v_name || ' (déposé par ' || coalesce(private.actor_name(), '?') || ')',
    '/permis', 'normal', 'permis_retentions', v_id::text, 'permis-depot-' || v_id);
  if v_target is not null then
    perform private.notify_perm('permis.decide', 'permis', 'Dépôt ' || v_ref || ' rattaché à ' || v_tref,
      'Même numéro de permis que la fiche ' || v_tref || ' déjà en cours : le dépôt en reprend la décision.', '/permis', 'normal', 'permis_retentions', v_target::text, 'permis-merge-' || v_id);
  end if;
  return v_id;
end $$;

