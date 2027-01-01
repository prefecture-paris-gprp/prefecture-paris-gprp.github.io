-- Permis : nouvelle décision « annulation du permis » avec interdiction de conduire d'une durée donnée.
-- La durée et les dates réutilisent les colonnes de suspension (début, fin de l'interdiction).
-- Une interdiction en cours figure dans la liste des forces de l'ordre, comme les suspensions.

alter table public.permis_retentions drop constraint if exists permis_retentions_decision_check;
alter table public.permis_retentions add constraint permis_retentions_decision_check check (decision in ('annulee', 'suspension', 'annulation'));
alter table public.permis_retentions drop constraint if exists permis_retentions_check1;
alter table public.permis_retentions add constraint permis_retentions_check1 check (decision is null or decision not in ('suspension', 'annulation')
  or (suspension_amount is not null and suspension_unit is not null and suspension_start is not null and suspension_end > suspension_start));

create or replace function public.permis_retention_decide(p_id uuid, p_decision text, p_reasons text, p_amount integer default null, p_unit text default null, p_start timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_start timestamptz; v_end timestamptz; v_reasons text; v_duree boolean := p_decision in ('suspension', 'annulation');
begin
  perform private.require_perm('permis.decide');
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null then raise exception 'Rétention introuvable' using errcode = 'P0002'; end if;
  if r.status <> 'en_attente' then raise exception 'Cette rétention est déjà traitée' using errcode = '22023'; end if;
  if p_decision not in ('annulee', 'suspension', 'annulation') then raise exception 'Décision invalide' using errcode = '22023'; end if;
  v_reasons := private.permis_txt(p_reasons, 4000);
  if v_reasons is null or length(v_reasons) < 3 then raise exception 'Les motifs de la décision sont obligatoires' using errcode = '22023'; end if;
  if v_duree then
    if p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'Durée invalide' using errcode = '22023'; end if;
    if p_unit not in ('heures', 'jours', 'semaines', 'mois') then raise exception 'Unité de durée invalide' using errcode = '22023'; end if;
    v_start := coalesce(p_start, r.retained_at);
    v_end := v_start + make_interval(hours => case when p_unit = 'heures' then p_amount else 0 end,
      days => case p_unit when 'jours' then p_amount when 'semaines' then p_amount * 7 else 0 end,
      months => case when p_unit = 'mois' then p_amount else 0 end);
  end if;
  update public.permis_retentions set status = 'traitee', decision = p_decision, decision_reasons = v_reasons,
    suspension_amount = case when v_duree then p_amount end, suspension_unit = case when v_duree then p_unit end,
    suspension_start = v_start, suspension_end = v_end,
    decided_at = now(), decided_by = auth.uid(), decided_by_name = private.actor_name(), updated_at = now()
  where id = p_id;
  perform private.audit('permis_retention_decide', 'permis_retentions', p_id::text, jsonb_build_object('statut', 'en_attente'),
    jsonb_build_object('decision', p_decision, 'duree', case when v_duree then p_amount || ' ' || p_unit end, 'fin', v_end), 'permis', v_reasons);
end $$;

-- Levée anticipée : suspension ou interdiction de conduire (le permis annulé reste annulé).
create or replace function public.permis_suspension_lift(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_reason text;
begin
  perform private.require_perm('permis.decide');
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null or r.decision not in ('suspension', 'annulation') then raise exception 'Suspension ou interdiction introuvable' using errcode = 'P0002'; end if;
  if r.lifted_at is not null or r.suspension_end <= now() then raise exception 'Elle n''est plus en cours' using errcode = '22023'; end if;
  v_reason := private.permis_txt(p_reason, 2000);
  if v_reason is null then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.permis_retentions set lifted_at = now(), lifted_by_name = private.actor_name(), lift_reason = v_reason, updated_at = now() where id = p_id;
  perform private.audit('permis_suspension_lift', 'permis_retentions', p_id::text, null, jsonb_build_object('decision', r.decision, 'fin_prevue', r.suspension_end), 'permis', v_reason);
end $$;

drop function if exists public.permis_suspensions_en_cours();
create function public.permis_suspensions_en_cours()
returns table (id uuid, ref text, holder_name text, permit_number text, infraction text, motif text, suspension_start timestamptz, suspension_end timestamptz, service text, decision text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.permis_depot_allowed(auth.uid()) or private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide'])) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return query
    select r.id, r.ref, r.holder_name, r.permit_number, r.infraction, r.decision_reasons, r.suspension_start, r.suspension_end, r.service, r.decision
    from public.permis_retentions r
    where r.status = 'traitee' and r.decision in ('suspension', 'annulation') and r.lifted_at is null and r.suspension_end > now()
    order by r.suspension_end;
end $$;
revoke all on function public.permis_suspensions_en_cours() from public, anon;
grant execute on function public.permis_suspensions_en_cours() to authenticated;
