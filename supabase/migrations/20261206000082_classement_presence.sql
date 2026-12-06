-- =============================================================================
-- 0082 — Tableau de bord : classement des agents les plus présents (heures de
-- service saisies en paie). Semaine passée (podium), mois en cours et général.
-- Le mois regroupe les semaines dont le jeudi tombe dans le mois (règle ISO).
-- Visible par le personnel de la Préfecture ; seuls le nom, la photo et le
-- total d'heures sont renvoyés.
-- =============================================================================
create or replace function public.presence_ranking(p_limit int default 10)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_week text := private.period_add(private.period_of(now()), -1);
  v_month date := date_trunc('month', (now() at time zone 'Europe/Paris'))::date;
  v_lim int := least(greatest(coalesce(p_limit, 10), 3), 50);
begin
  if not (private.is_prefecture_staff(auth.uid()) or private.has_any_perm(array['paie.read', 'paie.hours'])) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'week', jsonb_build_object('period', v_week, 'rows', private.presence_rows(array[v_week], v_lim)),
    'month', jsonb_build_object('month', to_char(v_month, 'YYYY-MM'),
      'periods', to_jsonb(private.month_periods(v_month)), 'rows', private.presence_rows(private.month_periods(v_month), v_lim)),
    'all', jsonb_build_object('rows', private.presence_rows(null, v_lim)));
end $$;

-- Semaines (AAAA-Sss) dont le jeudi tombe dans le mois donné.
create or replace function private.month_periods(p_month date) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(to_char(d - 3, 'IYYY-"S"IW') order by d), '{}')
  from generate_series(p_month, (p_month + interval '1 month - 1 day')::date, interval '1 day') g(d0), lateral (select g.d0::date as d) x
  where extract(isodow from x.d) = 4
$$;

-- Classement : total des heures par agent en poste (null = toutes les semaines).
create or replace function private.presence_rows(p_periods text[], p_limit int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(r order by r.rang), '[]'::jsonb) from (
    select rank() over (order by sum(h.hours) desc) as rang,
      a.first_name || ' ' || upper(a.last_name) as name, sum(h.hours) as hours, count(distinct h.period) as weeks,
      p.photo_path, p.avatar_url, g.name as grade
    from public.pay_hours h
    join public.agents a on a.id = h.agent_id
    left join public.profiles p on p.id = a.profile_id
    left join public.grades g on g.id = a.grade_id
    where (p_periods is null or h.period = any(p_periods)) and h.hours > 0
      and (a.departure_date is null or a.departure_date > current_date)
    group by a.id, a.first_name, a.last_name, p.photo_path, p.avatar_url, g.name
    order by sum(h.hours) desc, a.last_name
    limit p_limit
  ) r
$$;

revoke all on function public.presence_ranking(int) from public, anon;
grant execute on function public.presence_ranking(int) to authenticated;
