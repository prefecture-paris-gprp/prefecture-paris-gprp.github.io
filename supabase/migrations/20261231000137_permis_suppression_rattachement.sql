-- =============================================================================
-- 0137 — Suppression et rattachement de rétentions de permis.
-- Réservé à permis.decide, motif obligatoire, fiche supprimée conservée
-- intégralement dans le journal d'audit.
-- Rattacher : on choisit la fiche gardée et la fiche supprimée ; la fiche gardée
-- peut reprendre la décision (suspension, levée, annulation) de la fiche
-- supprimée, et récupère les informations qui lui manquent (casier, photo,
-- n° de permis…).
-- =============================================================================
create or replace function private.permis_delete_row(p_id uuid, p_reason text, p_action text, p_after jsonb default null) returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions;
begin
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null then raise exception 'Fiche introuvable' using errcode = 'P0002'; end if;
  perform private.audit(p_action, 'permis_retentions', p_id::text, to_jsonb(r), p_after, 'permis', p_reason);
  perform set_config('app.allow_delete', 'permis_retentions', true);
  delete from public.permis_retentions where id = p_id;
  perform set_config('app.allow_delete', '', true);
end $$;

create or replace function public.permis_retention_delete(p_id uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform private.require_perm('permis.decide');
  if v_reason is null or length(v_reason) < 3 then raise exception 'Motif de la suppression obligatoire' using errcode = '22023'; end if;
  perform private.permis_delete_row(p_id, left(v_reason, 500), 'permis_retention_delete');
end $$;

create or replace function public.permis_retention_merge(p_keep uuid, p_remove uuid, p_take_decision boolean, p_reason text default null) returns void language plpgsql security definer set search_path = '' as $$
declare k public.permis_retentions; d public.permis_retentions; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  perform private.require_perm('permis.decide');
  if p_keep = p_remove then raise exception 'Choisissez deux fiches différentes' using errcode = '22023'; end if;
  select * into k from public.permis_retentions where id = p_keep for update;
  select * into d from public.permis_retentions where id = p_remove for update;
  if k.id is null or d.id is null then raise exception 'Fiche introuvable' using errcode = 'P0002'; end if;
  if p_take_decision and d.status = 'traitee' then
    update public.permis_retentions set status = d.status, decision = d.decision, suspension_amount = d.suspension_amount, suspension_unit = d.suspension_unit,
      suspension_start = d.suspension_start, suspension_end = d.suspension_end, decision_reasons = d.decision_reasons, decided_at = d.decided_at,
      decided_by = d.decided_by, decided_by_name = d.decided_by_name, lifted_at = d.lifted_at, lifted_by_name = d.lifted_by_name, lift_reason = d.lift_reason
    where id = p_keep;
  end if;
  -- Informations manquantes sur la fiche gardée.
  update public.permis_retentions set locker = coalesce(locker, d.locker), photo_path = coalesce(photo_path, d.photo_path),
    permit_number = coalesce(permit_number, d.permit_number), holder_birth = coalesce(holder_birth, d.holder_birth),
    holder_phone = coalesce(holder_phone, d.holder_phone), vehicle = coalesce(vehicle, d.vehicle), place = coalesce(place, d.place),
    officer = coalesce(officer, d.officer), service = coalesce(service, d.service), updated_at = now()
  where id = p_keep;
  perform private.permis_delete_row(p_remove, coalesce(left(v_reason, 500), 'Doublon rattaché à ' || k.ref), 'permis_retention_merge',
    jsonb_build_object('gardee', k.ref, 'decision_reprise', p_take_decision and d.status = 'traitee'));
end $$;

revoke all on function private.permis_delete_row(uuid, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.permis_retention_delete(uuid, text), public.permis_retention_merge(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.permis_retention_delete(uuid, text), public.permis_retention_merge(uuid, uuid, boolean, text) to authenticated;
