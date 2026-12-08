-- =============================================================================
-- 0087 — Exonérations accordées depuis la fiche entreprise.
--  • Deux types : « démarrage » (reprend les taux et la durée du barème en
--    vigueur, ex. reprise d'entreprise) ou « manuelle » (durée, taux et
--    dégressivité choisis).
--  • Les exonérations accordées s'appliquent même si l'exonération automatique
--    de démarrage est désactivée dans le barème.
--  • Retrait possible (erreur de saisie) tant qu'aucune déclaration ne l'a
--    utilisée ; motif obligatoire, journal d'audit.
-- =============================================================================

alter table public.company_exemption_windows drop constraint company_exemption_windows_source_check;
alter table public.company_exemption_windows add constraint company_exemption_windows_source_check
  check (source in ('auto', 'accordee', 'manuelle', 'import'));

create or replace function private.exemption_for(p_company uuid, p_period text, p_params jsonb, p_open boolean)
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  w public.company_exemption_windows; v_mode text; v_start text; v_rank int; v_created timestamptz;
  v_auto boolean := coalesce((p_params ->> 'exoActive')::boolean, false);
begin
  select exemption_mode, activity_start_period, created_at into v_mode, v_start, v_created
    from public.companies where id = p_company;
  -- Barème sans exonération : seules les exonérations accordées s'appliquent.
  select * into w from public.company_exemption_windows
    where company_id = p_company and start_period <= p_period and (v_auto or source in ('accordee', 'manuelle'))
    order by start_period desc limit 1;
  if not v_auto then
    if w.id is null then return null; end if;
  -- Mode « auto » : une seule fenêtre automatique, débutant au début d'activité
  -- ou, à défaut, à la semaine de création (au plus tôt au début du suivi).
  elsif w.id is null and v_mode = 'auto'
     and not exists (select 1 from public.company_exemption_windows where company_id = p_company) then
    v_start := coalesce(v_start, greatest(private.period_of(v_created), coalesce(p_params ->> 'debutSuivi', '0000-S00')));
    if v_start > p_period then return null; end if;
    if p_open then
      insert into public.company_exemption_windows(company_id, start_period, periods, degressive, rate_is, rate_cot, source, reason)
      values (p_company, v_start, (p_params ->> 'exoPeriodes')::int, (p_params ->> 'exoDegressif')::boolean,
              (p_params ->> 'exoIS')::numeric, (p_params ->> 'exoCot')::numeric, 'auto', 'Première déclaration')
      returning * into w;
    else
      w.start_period := v_start; w.periods := (p_params ->> 'exoPeriodes')::int;
      w.degressive := (p_params ->> 'exoDegressif')::boolean;
      w.rate_is := (p_params ->> 'exoIS')::numeric; w.rate_cot := (p_params ->> 'exoCot')::numeric;
    end if;
  end if;
  if w.start_period is null then return null; end if;
  v_rank := private.period_diff(p_period, w.start_period) + 1;
  if v_rank < 1 or v_rank > w.periods then return null; end if;
  return jsonb_build_object('rang', v_rank, 'sur', w.periods, 'degressif', w.degressive,
    'exoIS', w.rate_is, 'exoCot', w.rate_cot, 'fin', private.period_add(w.start_period, w.periods - 1));
end $$;

-- Ancienne version (sans type), jamais appelée par le site.
drop function if exists public.company_grant_exemption(uuid, text, int, text);

create or replace function public.company_grant_exemption(
  p_company uuid, p_kind text, p_start text, p_periods int, p_rate_is numeric, p_rate_cot numeric, p_degressive boolean, p_reason text)
returns uuid language plpgsql security definer
set search_path = '' as $$
declare v_id uuid; v_p jsonb := (private.current_tax_rules()).params; w public.company_exemption_windows;
begin
  perform private.require_perm('finance.declarations');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Entreprise introuvable' using errcode = 'P0002'; end if;
  if p_start is null or p_start !~ '^[0-9]{4}-S[0-9]{2}$' then raise exception 'Semaine de départ invalide' using errcode = '22023'; end if;
  if p_kind = 'demarrage' then
    w.periods := coalesce((v_p ->> 'exoPeriodes')::int, 0); w.degressive := coalesce((v_p ->> 'exoDegressif')::boolean, false);
    w.rate_is := coalesce((v_p ->> 'exoIS')::numeric, 0); w.rate_cot := coalesce((v_p ->> 'exoCot')::numeric, 0);
    w.source := 'accordee';
  elsif p_kind = 'manuelle' then
    w.periods := p_periods; w.degressive := coalesce(p_degressive, false);
    w.rate_is := p_rate_is; w.rate_cot := p_rate_cot; w.source := 'manuelle';
  else
    raise exception 'Type d''exonération inconnu' using errcode = '22023';
  end if;
  if w.periods is null or w.periods not between 1 and 52 then raise exception 'Durée : de 1 à 52 semaines' using errcode = '22023'; end if;
  if w.rate_is is null or w.rate_is not between 0 and 100 or w.rate_cot is null or w.rate_cot not between 0 and 100 then
    raise exception 'Taux : de 0 à 100 %%' using errcode = '22023';
  end if;
  if w.rate_is = 0 and w.rate_cot = 0 then raise exception 'Au moins un taux doit être supérieur à 0' using errcode = '22023'; end if;
  if exists (select 1 from public.company_exemption_windows where company_id = p_company and start_period = p_start) then
    raise exception 'Une exonération commence déjà cette semaine-là' using errcode = '23505';
  end if;
  insert into public.company_exemption_windows(company_id, start_period, periods, degressive, rate_is, rate_cot, source, reason, created_by)
  values (p_company, p_start, w.periods, w.degressive, w.rate_is, w.rate_cot, w.source, trim(p_reason), auth.uid())
  returning id into v_id;
  perform private.audit('exemption_grant', 'company_exemption_windows', v_id::text, null,
    jsonb_build_object('company_id', p_company, 'kind', p_kind, 'start', p_start, 'periods', w.periods,
      'rate_is', w.rate_is, 'rate_cot', w.rate_cot, 'degressive', w.degressive), 'fiscalite', trim(p_reason));
  return v_id;
end $$;
revoke all on function public.company_grant_exemption(uuid, text, text, int, numeric, numeric, boolean, text) from public, anon;
grant execute on function public.company_grant_exemption(uuid, text, text, int, numeric, numeric, boolean, text) to authenticated;

-- Retrait d'une exonération accordée par erreur : seulement si aucune
-- déclaration (hors rejetée) n'a été déposée sur ses semaines.
create or replace function public.company_revoke_exemption(p_window uuid, p_reason text)
returns void language plpgsql security definer
set search_path = '' as $$
declare w public.company_exemption_windows;
begin
  perform private.require_perm('finance.declarations');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  select * into w from public.company_exemption_windows where id = p_window for update;
  if w.id is null then raise exception 'Exonération introuvable' using errcode = 'P0002'; end if;
  if w.source not in ('accordee', 'manuelle') then
    raise exception 'Seule une exonération accordée peut être retirée' using errcode = '42501';
  end if;
  if exists (select 1 from public.tax_declarations d where d.company_id = w.company_id and d.status <> 'rejected'
             and d.period between w.start_period and private.period_add(w.start_period, w.periods - 1)) then
    raise exception 'Des déclarations ont déjà été déposées pendant cette exonération : elle ne peut plus être retirée' using errcode = '55000';
  end if;
  delete from public.company_exemption_windows where id = p_window;
  perform private.audit('exemption_revoke', 'company_exemption_windows', p_window::text, to_jsonb(w), null, 'fiscalite', trim(p_reason));
end $$;
revoke all on function public.company_revoke_exemption(uuid, text) from public, anon;
grant execute on function public.company_revoke_exemption(uuid, text) to authenticated;
