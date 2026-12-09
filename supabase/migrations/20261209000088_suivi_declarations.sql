-- =============================================================================
-- 0088 — Suivi des déclarations (Finances publiques) : pour une semaine, quelle
-- entreprise a déclaré, doit encore déclarer ou est en retard, avec les autres
-- semaines non déclarées des 8 dernières semaines. Mêmes règles que les rappels
-- automatiques (entreprise active, début d'activité, début du suivi, fermeture
-- administrative, semaines dispensées).
-- =============================================================================
create or replace function public.declaration_tracking(p_period text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r public.tax_rule_versions := private.current_tax_rules();
  v_delai int := coalesce((r.params ->> 'delaiJours')::int, 0);
  v_debut text := coalesce(r.params ->> 'debutSuivi', '0000-S00');
  v_period text := coalesce(p_period, private.period_add(private.period_of(now()), -1));
  v_deadline timestamptz;
  v_rows jsonb;
begin
  if not private.has_any_perm(array['finance.read', 'finance.declarations']) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  if v_period !~ '^[0-9]{4}-S[0-9]{2}$' then raise exception 'Semaine invalide' using errcode = '22023'; end if;
  v_deadline := private.period_deadline(v_period, v_delai);

  with co as (
    select c.id, c.code, c.name, coalesce(c.activity_start_period, private.period_of(c.created_at)) as debut,
      exists (select 1 from public.company_sanctions s where s.company_id = c.id and s.kind = 'fermeture' and s.status in ('active', 'contestee')) as fermee,
      (select l.rp_name from public.company_leaders l where l.company_id = c.id and l.ended_at is null order by l.started_at desc limit 1) as dirigeant
    from public.companies c where c.active
  ), d as (
    select distinct on (t.company_id) t.company_id, t.ref, t.status, t.late, t.total, t.submitted_at, t.id
    from public.tax_declarations t where t.period = v_period and t.status in ('submitted', 'validated')
    order by t.company_id, t.version desc
  ), weeks as (
    select private.period_add(v_period, -g) as p from generate_series(1, 8) g
  )
  select coalesce(jsonb_agg(x order by x ->> 'ordre', x ->> 'nom'), '[]'::jsonb) into v_rows from (
    select jsonb_build_object(
      'id', co.id, 'code', co.code, 'nom', co.name, 'dirigeant', co.dirigeant,
      'statut', s.statut,
      'ordre', case s.statut when 'en_retard' then '1' when 'a_deposer' then '2' when 'deposee' then '3' when 'dispensee' then '4' else '5' end,
      'declaration', case when d.id is not null then jsonb_build_object('id', d.id, 'ref', d.ref, 'statut', d.status, 'retard', d.late,
        'total', d.total, 'deposeeLe', d.submitted_at) end,
      -- Semaines précédentes (8 dernières) échues sans déclaration ni dispense.
      'manquantes', (select coalesce(jsonb_agg(w.p order by w.p desc), '[]'::jsonb) from weeks w
        where not co.fermee and w.p >= co.debut and w.p >= v_debut and now() >= private.period_deadline(w.p, v_delai)
          and not exists (select 1 from public.tax_declarations t where t.company_id = co.id and t.period = w.p and t.status in ('submitted', 'validated'))
          and not exists (select 1 from public.company_period_waivers pw where pw.company_id = co.id and pw.period = w.p and pw.revoked_at is null))
    ) as x
    from co
    left join d on d.company_id = co.id
    cross join lateral (select case
      when d.id is not null then 'deposee'
      when exists (select 1 from public.company_period_waivers pw where pw.company_id = co.id and pw.period = v_period and pw.revoked_at is null) then 'dispensee'
      when co.fermee then 'fermee'
      when co.debut > v_period or v_period < v_debut then 'non_concernee'
      when now() < v_deadline then 'a_deposer'
      else 'en_retard' end as statut) s
  ) q;

  return jsonb_build_object('period', v_period, 'deadline', v_deadline, 'open', now() < v_deadline,
    'current', private.period_add(private.period_of(now()), -1), 'rows', v_rows);
end $$;
revoke all on function public.declaration_tracking(text) from public, anon;
grant execute on function public.declaration_tracking(text) to authenticated;
