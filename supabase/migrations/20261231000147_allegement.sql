-- =============================================================================
-- 0147 — Allègement de la charge du serveur.
-- 1. my_context() : tout ce que le site lit à l'ouverture, en une seule requête
--    (au lieu de 9 à 12).
-- 2. Rôles Discord : le profil n'est réécrit que si les rôles ont changé (ou
--    toutes les heures pour la date de lecture), ce qui évite un rechargement
--    complet du site à chaque relecture des rôles.
-- 3. Temps réel : retrait des tables qu'aucune page n'écoute.
-- =============================================================================
create or replace function public.my_context()
returns jsonb language plpgsql stable set search_path = '' as $$
declare r jsonb := '{}'::jsonb; v_uid uuid := auth.uid(); v jsonb;
begin
  if v_uid is null then return r; end if;
  select to_jsonb(p) into v from public.profiles p where p.id = v_uid; r := r || jsonb_build_object('profile', v);
  begin r := r || jsonb_build_object('permissions', coalesce((select jsonb_agg(x) from public.my_permissions() x), '[]'::jsonb)); exception when others then null; end;
  begin r := r || jsonb_build_object('companies', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('convoyeur', coalesce(co.convoyeur, false)))
      from public.my_companies() c left join public.companies co on co.id = c.company_id), '[]'::jsonb)); exception when others then null; end;
  begin r := r || jsonb_build_object('budget_accounts', coalesce((select jsonb_agg(to_jsonb(b)) from public.my_budget_accounts() b), '[]'::jsonb)); exception when others then null; end;
  begin r := r || jsonb_build_object('convoys', coalesce((select jsonb_agg(to_jsonb(c)) from public.my_convoys() c), '[]'::jsonb)); exception when others then null; end;
  begin r := r || jsonb_build_object('associations', coalesce((select jsonb_agg(to_jsonb(a)) from public.my_associations() a), '[]'::jsonb)); exception when others then null; end;
  begin r := r || jsonb_build_object('radiation', public.radiation_me()); exception when others then null; end;
  begin r := r || jsonb_build_object('permis_depot', public.permis_depot_me()); exception when others then null; end;
  begin r := r || jsonb_build_object('site_manager', public.site_manager_me()); exception when others then null; end;
  begin r := r || jsonb_build_object(
      'grade_name', (select g.name from public.grades g join public.profiles p on p.grade_id = g.id where p.id = v_uid),
      'service_name', (select s.name from public.services s join public.profiles p on p.service_id = s.id where p.id = v_uid));
  exception when others then null; end;
  return r;
end $$;
revoke all on function public.my_context() from public, anon;
grant execute on function public.my_context() to authenticated;

create or replace function public.discord_roles_store(p_user uuid, p_discord text, p_roles text[])
 returns integer language plpgsql security definer set search_path = '' as $$
declare v_roles text[] := coalesce((select array_agg(distinct r order by r) from unnest(coalesce(p_roles, '{}')) r where r ~ '^[0-9]{5,25}$'), '{}');
begin
  if not exists (select 1 from public.profiles where id = p_user and discord_id = p_discord) then
    raise exception 'Compte Discord différent du profil' using errcode = '42501';
  end if;
  update public.profiles set discord_roles = v_roles, discord_roles_at = now()
  where id = p_user and (discord_roles is distinct from v_roles or discord_roles_at is null or discord_roles_at < now() - interval '1 hour');
  perform private.service_autoapprove(p_discord);
  perform private.role_autoapprove(p_user);
  perform private.role_autorevoke(p_user);
  return cardinality(v_roles);
end $$;

do $$ declare t text; begin
  foreach t in array array['contracts', 'security_incidents', 'tax_assessments', 'tax_declarations'] loop
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;
