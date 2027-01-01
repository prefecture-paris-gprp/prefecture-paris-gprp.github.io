-- Permis : modification de la sanction d'une rétention déjà traitée (décision, durée, début, motifs).
-- Réservée à permis.decide, motif de modification obligatoire, ancienne et nouvelle sanction au journal.
-- Une levée éventuelle est effacée : la nouvelle sanction s'applique telle que saisie.
alter table public.permis_retentions add column if not exists modified_at timestamptz,
  add column if not exists modified_by_name text, add column if not exists modify_reason text check (modify_reason is null or length(modify_reason) <= 2000);

create or replace function public.permis_retention_modify(p_id uuid, p_decision text, p_reasons text, p_amount integer, p_unit text, p_start timestamptz, p_why text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_start timestamptz; v_end timestamptz; v_reasons text; v_why text; v_duree boolean := p_decision in ('suspension', 'annulation');
begin
  perform private.require_perm('permis.decide');
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null then raise exception 'Rétention introuvable' using errcode = 'P0002'; end if;
  if r.status <> 'traitee' then raise exception 'Cette rétention n''est pas encore traitée' using errcode = '22023'; end if;
  if p_decision not in ('annulee', 'suspension', 'annulation') then raise exception 'Décision invalide' using errcode = '22023'; end if;
  v_reasons := private.permis_txt(p_reasons, 4000);
  if v_reasons is null or length(v_reasons) < 3 then raise exception 'Les motifs de la décision sont obligatoires' using errcode = '22023'; end if;
  v_why := private.permis_txt(p_why, 2000);
  if v_why is null or length(v_why) < 3 then raise exception 'Le motif de la modification est obligatoire' using errcode = '22023'; end if;
  if v_duree then
    if p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'Durée invalide' using errcode = '22023'; end if;
    if p_unit not in ('heures', 'jours', 'semaines', 'mois') then raise exception 'Unité de durée invalide' using errcode = '22023'; end if;
    v_start := coalesce(p_start, r.suspension_start, r.retained_at);
    v_end := v_start + make_interval(hours => case when p_unit = 'heures' then p_amount else 0 end,
      days => case p_unit when 'jours' then p_amount when 'semaines' then p_amount * 7 else 0 end,
      months => case when p_unit = 'mois' then p_amount else 0 end);
  end if;
  update public.permis_retentions set decision = p_decision, decision_reasons = v_reasons,
    suspension_amount = case when v_duree then p_amount end, suspension_unit = case when v_duree then p_unit end,
    suspension_start = v_start, suspension_end = v_end, lifted_at = null, lifted_by_name = null, lift_reason = null,
    modified_at = now(), modified_by_name = private.actor_name(), modify_reason = v_why, updated_at = now()
  where id = p_id;
  perform private.audit('permis_retention_modify', 'permis_retentions', p_id::text,
    jsonb_build_object('decision', r.decision, 'duree', case when r.suspension_amount is not null then r.suspension_amount || ' ' || r.suspension_unit end, 'debut', r.suspension_start, 'fin', r.suspension_end, 'levee', r.lifted_at),
    jsonb_build_object('decision', p_decision, 'duree', case when v_duree then p_amount || ' ' || p_unit end, 'debut', v_start, 'fin', v_end), 'permis', v_why);
end $$;
revoke all on function public.permis_retention_modify(uuid, text, text, integer, text, timestamptz, text) from public, anon;
grant execute on function public.permis_retention_modify(uuid, text, text, integer, text, timestamptz, text) to authenticated;

-- Version portable : message à jour (plus de code, connexion par identifiant).
create or replace function public.portable_ping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sid uuid := nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id', '')::uuid; d public.portable_devices;
begin
  select * into d from public.portable_devices where session_id = v_sid;
  if d.id is null or d.revoked_at is not null then raise exception 'Appareil non reconnu : reconnectez-vous avec votre identifiant' using errcode = '42501'; end if;
  update public.portable_devices set last_seen_at = now() where id = d.id and last_seen_at < now() - interval '1 minute';
  return jsonb_build_object('id', d.id, 'label', d.label);
end $$;
