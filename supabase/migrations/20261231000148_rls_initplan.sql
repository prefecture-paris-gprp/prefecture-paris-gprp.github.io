-- =============================================================================
-- 0148 — Règles d'accès (RLS) : vérification des droits une fois par requête.
-- Les appels qui ne dépendent pas de la ligne lue (auth.uid(), private.has_perm('…'),
-- private.has_any_perm(array[…]), fonctions private.xxx() sans argument) sont
-- placés dans un sous-select : Postgres les calcule une seule fois par requête
-- au lieu d'une fois par ligne. Résultat identique, charge bien moindre.
-- =============================================================================
create or replace function private.rls_wrap(p text) returns text language plpgsql immutable as $$
declare r text := p;
begin
  if r is null then return null; end if;
  -- Retire d'abord un éventuel emballage existant pour ne pas l'emballer deux fois.
  r := regexp_replace(r, '\(\s*SELECT\s+(auth\.uid\(\))\s+AS\s+uid\s*\)', '\1', 'gi');
  r := regexp_replace(r, '(?<!SELECT )\m(auth\.uid\(\)|auth\.jwt\(\))', '(SELECT \1)', 'g');
  r := regexp_replace(r, '(?<!SELECT )\m(private\.has_perm\(''[^'']*''::text\))', '(SELECT \1)', 'g');
  r := regexp_replace(r, '(?<!SELECT )\m(private\.has_any_perm\(ARRAY\[[^\]\(\)]*\]\))', '(SELECT \1)', 'g');
  r := regexp_replace(r, '(?<!SELECT )\m(private\.[a-z_]+\(\))', '(SELECT \1)', 'g');
  return r;
end $$;

do $$
declare p record; q text; w text; n int := 0;
begin
  for p in select * from pg_policies where schemaname = 'public' loop
    q := private.rls_wrap(p.qual); w := private.rls_wrap(p.with_check);
    if q is distinct from p.qual or w is distinct from p.with_check then
      execute format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
        || case when q is not null then format(' using (%s)', q) else '' end
        || case when w is not null then format(' with check (%s)', w) else '' end;
      n := n + 1;
    end if;
  end loop;
  raise notice '% règles d''accès optimisées', n;
end $$;

-- Présence : signal toutes les 60 s (au lieu de 30) ; « en ligne » jusqu'à 150 s sans signal.
CREATE OR REPLACE FUNCTION public.admin_activity_list()
 RETURNS TABLE(kind text, user_id uuid, name text, discord_username text, avatar_url text, photo_path text, discord_id text, account_status text, role text, first_login_at timestamp with time zone, last_login_at timestamp with time zone, last_seen_at timestamp with time zone, presence text, path text, label text, target text, device text, on_page_since timestamp with time zone, actions_7d integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
  perform private.require_perm('admin.activity');
  return query
  select 'compte'::text, p.id, coalesce(p.rp_name, p.discord_username, 'Sans nom'), p.discord_username, p.avatar_url, p.photo_path, p.discord_id, p.status::text,
    concat_ws(' · ', g.name, s.name), u.created_at, u.last_sign_in_at, pr.last_seen_at,
    case when pr.last_seen_at > now() - interval '150 seconds' and pr.visible then 'en_ligne'
         when pr.last_seen_at > now() - interval '15 minutes' then 'inactif' else 'hors_ligne' end,
    pr.path, pr.label, private.activity_target(pr.path), pr.device, pr.since,
    (select count(*)::int from public.audit_log a where a.actor_id = p.id and a.at > now() - interval '7 days')
  from public.profiles p
  left join auth.users u on u.id = p.id
  left join public.user_presence pr on pr.user_id = p.id
  left join public.grades g on g.id = p.grade_id
  left join public.services s on s.id = p.service_id
  union all
  -- Agents en poste et dirigeants actuels sans compte : jamais connectés.
  select 'jamais', null, x.name, null, null, null, x.discord_id, null, x.role, null, null, null, 'jamais', null, null, null, null, null, 0
  from (
    select distinct on (discord_id) discord_id, name, role from (
      select a.discord_id, a.first_name || ' ' || upper(a.last_name) as name, concat_ws(' · ', 'Agent', g.name, s.name) as role, 0 as o
      from public.agents a left join public.grades g on g.id = a.grade_id left join public.services s on s.id = a.service_id
      where a.departure_date is null or a.departure_date > current_date
      union all
      select l.discord_id, l.rp_name, 'Dirigeant · ' || c.name, 1
      from public.company_leaders l join public.companies c on c.id = l.company_id
      where l.ended_at is null and c.active
    ) y order by discord_id, o
  ) x
  where not exists (select 1 from public.profiles p where p.discord_id = x.discord_id);
end $function$;
