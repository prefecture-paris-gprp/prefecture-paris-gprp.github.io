-- =============================================================================
-- 0094 — Suivi des relances (Finances publiques) : pour chaque entreprise et
-- chaque semaine en défaut des 12 dernières semaines, où en est la procédure :
-- avis de retard, relance, mise en demeure, délai de régularisation, dépôt
-- tardif, fermeture administrative. Les étapes sont lues dans les avis émis
-- (images) et dans la file Discord (envois en mention de rôle).
-- =============================================================================
create or replace function public.recovery_tracking()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.tax_rule_versions := private.current_tax_rules();
  v_delai int := coalesce((r.params ->> 'delaiJours')::int, 0);
  v_md int := greatest(1, least(30, coalesce((r.params ->> 'delaiMiseEnDemeureJours')::int, 3)));
  v_from text := greatest(coalesce(r.params ->> 'debutSuivi', '0000-S00'), private.period_add(private.period_of(now()), -12));
  v_rows jsonb;
begin
  if not private.has_any_perm(array['finance.read', 'finance.declarations']) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;

  with steps as (
    -- Clés : missing-<entreprise>-<semaine>, relance-…, demeure-…
    select m[1] as stage, m[2]::uuid as company_id, m[3] as period, min(at) as at
    from (
      select regexp_match(n.outbox_key, '^(missing|relance|demeure)-([0-9a-f-]{36})-([0-9]{4}-S[0-9]{2})$') m, n.created_at at
      from public.company_notices n where n.kind in ('retard', 'relance', 'mise_en_demeure')
      union all
      select regexp_match(o.idempotency_key, '^(missing|relance|demeure)-([0-9a-f-]{36})-([0-9]{4}-S[0-9]{2})$'), o.created_at
      from public.discord_outbox o where o.event_type in ('declaration_manquante', 'relance_retard', 'mise_en_demeure')
    ) x where m is not null and m[3] >= v_from
    group by 1, 2, 3
  ), cp as (
    select company_id, period,
      max(at) filter (where stage = 'missing') as retard_at,
      max(at) filter (where stage = 'relance') as relance_at,
      max(at) filter (where stage = 'demeure') as demeure_at
    from steps group by 1, 2
  ), base as (
    select cp.*, c.code, c.name, c.active,
      (select l.rp_name from public.company_leaders l where l.company_id = c.id and l.ended_at is null order by l.started_at desc limit 1) as dirigeant,
      (select coalesce(n.data ->> 'regularisationAt', null)::timestamptz from public.company_notices n
        where n.outbox_key = 'demeure-' || cp.company_id || '-' || cp.period) as regul_notice,
      (select jsonb_build_object('ref', t.ref, 'deposeeLe', t.submitted_at, 'statut', t.status) from public.tax_declarations t
        where t.company_id = cp.company_id and t.period = cp.period and t.status in ('submitted', 'validated') order by t.version desc limit 1) as declaration,
      exists (select 1 from public.company_period_waivers w where w.company_id = cp.company_id and w.period = cp.period and w.revoked_at is null) as dispensee,
      (select jsonb_build_object('id', s.id, 'ref', s.ref, 'statut', s.status, 'decideeLe', s.decided_on) from public.company_sanctions s
        where s.company_id = cp.company_id and s.kind = 'fermeture' and s.status in ('active', 'contestee') order by s.created_at desc limit 1) as fermeture
    from cp join public.companies c on c.id = cp.company_id
  )
  select coalesce(jsonb_agg(x order by x ->> 'ordre', x ->> 'depuis' desc nulls last, x ->> 'nom'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object(
      'id', b.company_id, 'code', b.code, 'nom', b.name, 'dirigeant', b.dirigeant, 'active', b.active,
      'semaine', b.period, 'dateLimite', private.period_deadline(b.period, v_delai),
      'retardLe', b.retard_at, 'relanceLe', b.relance_at, 'miseEnDemeureLe', b.demeure_at,
      'regularisationAvant', g.regul,
      'declaration', b.declaration, 'dispensee', b.dispensee, 'fermeture', b.fermeture,
      'etape', e.etape,
      'ordre', case e.etape when 'delai_depasse' then '1' when 'mise_en_demeure' then '2' when 'relance' then '3' when 'retard' then '4'
        when 'fermee' then '5' when 'desactivee' then '7' else '6' end,
      'depuis', coalesce(b.demeure_at, b.relance_at, b.retard_at)
    ) as x
    from base b
    cross join lateral (select coalesce(b.regul_notice,
      case when b.demeure_at is not null then ((b.demeure_at at time zone 'Europe/Paris')::date + v_md + 1)::timestamp at time zone 'Europe/Paris' end) as regul) g
    cross join lateral (select case
      when b.declaration is not null then 'regularisee'
      when b.dispensee then 'dispensee'
      when b.fermeture is not null then 'fermee'
      when not b.active then 'desactivee'
      when b.demeure_at is not null and now() >= g.regul then 'delai_depasse'
      when b.demeure_at is not null then 'mise_en_demeure'
      when b.relance_at is not null then 'relance'
      else 'retard' end as etape) e
  ) q;

  return jsonb_build_object('now', now(), 'delaiMiseEnDemeureJours', v_md, 'depuis', v_from,
    'canClose', private.has_perm('companies.sanctions'), 'rows', v_rows);
end $$;
revoke all on function public.recovery_tracking() from public, anon;
grant execute on function public.recovery_tracking() to authenticated;
