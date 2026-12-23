-- =============================================================================
-- 0121 — Analyse IA des déclarations moins sensible.
-- Réglage « sensibilite » (basse par défaut) : basse = seules les anomalies graves
-- d'une déclaration jugée à risque deviennent des alertes ; normale = à partir de
-- « à vérifier » ; haute = tout (ancien comportement). Les notifications IA ne
-- partent que pour une anomalie grave, sauf en sensibilité haute.
-- =============================================================================

create or replace function private.declaration_ai_sensibilite() returns text language sql stable security definer set search_path = '' as $$
  select case when private.setting('analyse_ia_declarations') ->> 'sensibilite' in ('basse', 'normale', 'haute')
    then private.setting('analyse_ia_declarations') ->> 'sensibilite' else 'basse' end
$$;
revoke all on function private.declaration_ai_sensibilite() from public, anon, authenticated;

create or replace function public.declaration_ai_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_any_perm(array['finance.read', 'finance.declarations', 'finance.controls', 'finance.rules']) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return jsonb_build_object('actif', private.declaration_ai_enabled(), 'sensibilite', private.declaration_ai_sensibilite(),
    'enAttente', (select count(*) from public.declaration_ai_reviews where status in ('pending', 'running')),
    'erreurs', (select count(*) from public.declaration_ai_reviews where status = 'error'));
end $$;

drop function public.declaration_ai_settings_save(boolean);
create function public.declaration_ai_settings_save(p_actif boolean, p_sensibilite text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.require_perm('finance.rules');
  if p_actif is null then raise exception 'Réglage invalide' using errcode = '22023'; end if;
  if p_sensibilite is not null and p_sensibilite not in ('basse', 'normale', 'haute') then raise exception 'Sensibilité invalide' using errcode = '22023'; end if;
  v := jsonb_build_object('actif', p_actif, 'sensibilite', coalesce(p_sensibilite, private.declaration_ai_sensibilite()));
  insert into public.settings_versions(key, version, value, reason, created_by)
  select 'analyse_ia_declarations', coalesce(max(version), 0) + 1, v, 'Analyse IA des déclarations', auth.uid()
  from public.settings_versions where key = 'analyse_ia_declarations';
  perform private.audit('declaration_ai_settings_save', 'settings', 'analyse_ia_declarations', null, v, 'fiscalite');
end $$;
revoke all on function public.declaration_ai_settings_save(boolean, text) from public, anon;
grant execute on function public.declaration_ai_settings_save(boolean, text) to authenticated;

create or replace function public.declaration_ai_result(p_id uuid, p_result jsonb, p_model text, p_error text)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.tax_declarations; a jsonb; v_lvl int; v_max int := 0; v_n int := 0; v_list text; v_name text; v_notify int; v_risque int; v_min int; v_sens text;
begin
  select * into d from public.tax_declarations where id = p_id;
  if d.id is null then return 0; end if;
  if p_error is not null or p_result is null or jsonb_typeof(p_result) <> 'object' then
    update public.declaration_ai_reviews set status = 'error', error = left(coalesce(p_error, 'Réponse invalide'), 500) where declaration_id = p_id;
    return 0;
  end if;
  v_risque := least(greatest(coalesce((p_result ->> 'risque')::int, 0), 0), 3);
  -- Sensibilité : seules les anomalies au moins à ce niveau deviennent des alertes
  -- (les autres restent visibles dans la fiche d'analyse IA de la déclaration).
  v_sens := private.declaration_ai_sensibilite();
  v_min := case v_sens when 'haute' then 1 when 'normale' then 2 else 3 end;
  if v_sens = 'basse' and v_risque < 2 then v_min := 4; end if;
  -- Nouvelle analyse : les anomalies IA non classées sont remplacées.
  delete from public.declaration_alerts where declaration_id = p_id and resolved_at is null and code like 'ia\_%';
  for a in select value from jsonb_array_elements(case when jsonb_typeof(p_result -> 'anomalies') = 'array' then p_result -> 'anomalies' else '[]'::jsonb end) limit 8 loop
    continue when coalesce(trim(a ->> 'titre'), '') = '';
    v_lvl := least(greatest(coalesce((a ->> 'niveau')::int, 1), 1), 3);
    continue when v_lvl < v_min;
    insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
    values (d.id, d.company_id, d.period, 'ia_' || left(md5(lower(trim(a ->> 'titre'))), 10), v_lvl,
      'IA — ' || left(trim(a ->> 'titre'), 160) || coalesce(' : ' || nullif(left(trim(a ->> 'explication'), 700), ''), ''),
      jsonb_build_object('source', 'ia', 'model', left(p_model, 80)))
    on conflict (declaration_id, code) do nothing;
    if found then v_n := v_n + 1; v_max := greatest(v_max, v_lvl); end if;
  end loop;
  update public.declaration_ai_reviews set status = 'done', error = null, analysed_at = now(), model = left(p_model, 80),
    resume = left(coalesce(p_result ->> 'resume', ''), 1500), risque = v_risque,
    anomalies = (select coalesce(jsonb_agg(jsonb_build_object('titre', left(x ->> 'titre', 160), 'explication', left(x ->> 'explication', 700),
      'niveau', least(greatest(coalesce((x ->> 'niveau')::int, 1), 1), 3))), '[]'::jsonb)
      from (select value x from jsonb_array_elements(case when jsonb_typeof(p_result -> 'anomalies') = 'array' then p_result -> 'anomalies' else '[]'::jsonb end) limit 8) y
      where coalesce(trim(x ->> 'titre'), '') <> '')
  where declaration_id = p_id;

  -- Notification selon le même seuil que les contrôles automatiques.
  v_notify := greatest(coalesce((private.setting('alertes_declarations') ->> 'notifier')::int, 3), case when v_sens = 'haute' then 1 else 3 end);
  if v_n > 0 and v_max >= v_notify then
    select name into v_name from public.companies where id = d.company_id;
    select string_agg(message, E'\n' order by level desc) into v_list from public.declaration_alerts
    where declaration_id = p_id and resolved_at is null and code like 'ia\_%' and level >= v_notify;
    perform private.notify_perm('finance.declarations', 'fiscalite',
      'Analyse IA : ' || (case v_max when 3 then 'anomalie grave' when 2 then 'anomalie' else 'information' end) || ' — ' || v_name || ' (' || d.period || ')',
      v_list, '/fiscalite/declarations/' || d.id, case when v_max = 3 then 'high' else 'normal' end, 'tax_declarations', d.id::text, 'decl-ia-' || d.id || '-' || extract(epoch from now())::bigint);
    perform private.emit_event('declaration_alerte', 'decl-ia-' || d.id || '-' || extract(epoch from now())::bigint,
      jsonb_build_object('entreprise', v_name, 'periode', d.period, 'niveau', (case v_max when 3 then 'GRAVE' when 2 then 'attention' else 'information' end) || ' (analyse IA)',
        'alertes', v_list, 'message', 'Analyse IA de la déclaration de ' || v_name), null, null, '/fiscalite/declarations/' || d.id);
  end if;
  return v_n;
end $$;
