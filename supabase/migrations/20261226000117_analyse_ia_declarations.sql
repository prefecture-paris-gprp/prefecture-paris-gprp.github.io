-- =============================================================================
-- 0117 — Analyse des déclarations par l'IA (Gemini), en plus des contrôles
-- automatiques. Chaque déclaration déposée est mise en file ; la fonction
-- declaration-ai (planifiée) lui fournit le contexte (historique, registres,
-- alertes des règles, entreprises du même secteur) et enregistre le résultat :
-- un résumé, un niveau de risque et des anomalies, ajoutées aux alertes de la
-- déclaration (codes « ia_… »), classables comme les autres.
-- Réglage : clé « analyse_ia_declarations » ({ actif }), activée par défaut.
-- =============================================================================

create table public.declaration_ai_reviews (
  declaration_id uuid primary key references public.tax_declarations(id) on delete cascade,
  company_id uuid not null references public.companies(id),
  period text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'error')),
  attempts int not null default 0,
  requested_by_name text,
  model text,
  resume text,
  risque int check (risque between 0 and 3),
  anomalies jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  analysed_at timestamptz
);
create index declaration_ai_reviews_queue_idx on public.declaration_ai_reviews(created_at) where status in ('pending', 'running', 'error');
alter table public.declaration_ai_reviews enable row level security;
create policy declaration_ai_reviews_read on public.declaration_ai_reviews for select to authenticated
  using (private.has_any_perm(array['finance.read', 'finance.declarations', 'finance.controls', 'finance.rules']));

create table public.declaration_ai_log (user_id uuid not null, at timestamptz not null default now());
create index declaration_ai_log_idx on public.declaration_ai_log(user_id, at);
alter table public.declaration_ai_log enable row level security;

-- -----------------------------------------------------------------------------
-- Réglage
-- -----------------------------------------------------------------------------
create or replace function private.declaration_ai_enabled() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((private.setting('analyse_ia_declarations') ->> 'actif')::boolean, true)
$$;

create or replace function public.declaration_ai_settings() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_any_perm(array['finance.read', 'finance.declarations', 'finance.controls', 'finance.rules']) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return jsonb_build_object('actif', private.declaration_ai_enabled(),
    'enAttente', (select count(*) from public.declaration_ai_reviews where status in ('pending', 'running')),
    'erreurs', (select count(*) from public.declaration_ai_reviews where status = 'error'));
end $$;

create or replace function public.declaration_ai_settings_save(p_actif boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_perm('finance.rules');
  if p_actif is null then raise exception 'Réglage invalide' using errcode = '22023'; end if;
  insert into public.settings_versions(key, version, value, reason, created_by)
  select 'analyse_ia_declarations', coalesce(max(version), 0) + 1, jsonb_build_object('actif', p_actif), 'Analyse IA des déclarations', auth.uid()
  from public.settings_versions where key = 'analyse_ia_declarations';
  perform private.audit('declaration_ai_settings_save', 'settings', 'analyse_ia_declarations', null, jsonb_build_object('actif', p_actif), 'fiscalite');
end $$;

-- -----------------------------------------------------------------------------
-- Mise en file au dépôt
-- -----------------------------------------------------------------------------
create or replace function private.declaration_ai_queue(p_id uuid, p_by text) returns void language plpgsql security definer set search_path = '' as $$
declare d public.tax_declarations;
begin
  select * into d from public.tax_declarations where id = p_id;
  if d.id is null then return; end if;
  insert into public.declaration_ai_reviews(declaration_id, company_id, period, requested_by_name)
  values (d.id, d.company_id, d.period, p_by)
  on conflict (declaration_id) do update set status = 'pending', attempts = 0, error = null, requested_by_name = excluded.requested_by_name,
    created_at = now(), started_at = null;
end $$;

create or replace function private.ev_declaration_ai() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.office is null and new.legacy_id is null and new.status = 'submitted' and private.declaration_ai_enabled() then
    perform private.declaration_ai_queue(new.id, null);
  end if;
  return null;
end $$;
create trigger ev_declaration_ai after insert on public.tax_declarations for each row execute function private.ev_declaration_ai();

-- Demande manuelle (nouvelle analyse) par un agent des déclarations : 30 par heure.
create or replace function public.declaration_ai_request(p_decl uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.tax_declarations; v_used int;
begin
  perform private.require_perm('finance.declarations');
  select * into d from public.tax_declarations where id = p_decl;
  if d.id is null then raise exception 'Déclaration introuvable' using errcode = 'P0002'; end if;
  if d.office is not null then raise exception 'Déclaration d’office : pas d’analyse' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('declaration_ai_' || auth.uid()::text));
  select count(*) into v_used from public.declaration_ai_log where user_id = auth.uid() and at > now() - interval '1 hour';
  if v_used >= 30 then raise exception 'Limite atteinte : 30 analyses IA par heure. Réessayez plus tard.' using errcode = '54000'; end if;
  insert into public.declaration_ai_log(user_id) values (auth.uid());
  perform private.declaration_ai_queue(p_decl, private.actor_name());
end $$;

-- -----------------------------------------------------------------------------
-- Contexte transmis à l'IA (aucune donnée personnelle hors noms RP des salariés)
-- -----------------------------------------------------------------------------
create or replace function private.declaration_ai_context(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.tax_declarations; c public.companies; v_prev public.tax_declarations; v_start date; v_end date;
begin
  select * into d from public.tax_declarations where id = p_id;
  select * into c from public.companies where id = d.company_id;
  v_start := coalesce(d.period_start, private.period_monday(d.period));
  v_end := coalesce(d.period_end, private.period_monday(d.period) + 6);
  if d.supersedes_id is not null then select * into v_prev from public.tax_declarations where id = d.supersedes_id; end if;
  return jsonb_build_object(
    'aujourdhui', to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    'entreprise', jsonb_build_object('nom', c.name, 'activite', coalesce(c.activity, ''), 'exoneration', c.exemption_mode,
      'debut_activite', c.activity_start_period),
    'declaration', jsonb_build_object('periode', d.period, 'du', v_start, 'au', v_end, 'version', d.version, 'rectificative', d.rectificative,
      'retard', d.late, 'sans_activite', d.no_activity, 'ca', d.ca, 'charges', d.charges, 'masse_salariale', d.masse, 'nb_salaries', d.nb_salaries,
      'resultat', d.resultat, 'impot', d.impot, 'cotisations', d.cotisations, 'total_du', d.total, 'solde_compte', d.account_balance,
      'salaries', coalesce(d.salaries, '[]'::jsonb), 'note', left(coalesce(d.note, ''), 800),
      'justificatifs', coalesce(jsonb_array_length(case when jsonb_typeof(d.justificatifs) = 'array' then d.justificatifs end), 0)),
    'version_corrigee', case when v_prev.id is null then null else jsonb_build_object('ca', v_prev.ca, 'charges', v_prev.charges,
      'masse_salariale', v_prev.masse, 'nb_salaries', v_prev.nb_salaries, 'solde_compte', v_prev.account_balance) end,
    'historique', coalesce((select jsonb_agg(h order by h ->> 'periode' desc) from (
      select jsonb_build_object('periode', t.period, 'ca', t.ca, 'charges', t.charges, 'masse_salariale', t.masse, 'nb_salaries', t.nb_salaries,
        'solde_compte', t.account_balance, 'sans_activite', t.no_activity, 'retard', t.late, 'rectifiee', t.version > 1, 'statut', t.status) h
      from public.tax_declarations t
      where t.company_id = d.company_id and t.period < d.period and t.status in ('submitted', 'validated') and t.office is null
      order by t.period desc limit 10) x), '[]'::jsonb),
    'registre_salaries', coalesce((select jsonb_agg(jsonb_build_object('nom', e.full_name, 'poste', coalesce(e.position, ''),
        'salaire_hebdo', e.weekly_salary, 'embauche', e.hired_at) order by e.full_name)
      from public.company_employees e where e.company_id = d.company_id and e.left_at is null and (e.hired_at is null or e.hired_at <= v_end)), '[]'::jsonb),
    'registre_charges_semaine', coalesce((select jsonb_agg(jsonb_build_object('date', ch.spent_on, 'categorie', ch.category, 'libelle', left(ch.label, 120),
        'montant', ch.amount) order by ch.spent_on)
      from public.company_charges ch where ch.company_id = d.company_id and ch.period = d.period and ch.cancelled_at is null), '[]'::jsonb),
    'alertes_regles', coalesce((select jsonb_agg(jsonb_build_object('niveau', a.level, 'message', a.message, 'classee', a.resolved_at is not null))
      from public.declaration_alerts a where a.declaration_id = d.id and a.code not like 'ia\_%'), '[]'::jsonb),
    'secteur', (select jsonb_build_object('entreprises', count(*), 'ca_median', percentile_cont(0.5) within group (order by t.ca),
        'masse_mediane', percentile_cont(0.5) within group (order by t.masse), 'charges_mediane', percentile_cont(0.5) within group (order by t.charges))
      from public.tax_declarations t join public.companies o on o.id = t.company_id
      where coalesce(c.activity, '') <> '' and lower(o.activity) = lower(c.activity) and o.id <> c.id
        and t.period between private.period_add(d.period, -3) and d.period
        and t.status in ('submitted', 'validated') and t.office is null and not t.no_activity));
end $$;

-- -----------------------------------------------------------------------------
-- File de traitement (fonction serveur uniquement)
-- -----------------------------------------------------------------------------
create or replace function public.declaration_ai_claim(p_limit int default 5, p_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v jsonb := '[]'::jsonb; r record;
begin
  for r in
    select v2.declaration_id from public.declaration_ai_reviews v2
    where (p_id is null or v2.declaration_id = p_id)
      and (v2.status = 'pending'
        or (v2.status = 'running' and v2.started_at < now() - interval '10 minutes' and v2.attempts < 3)
        or (v2.status = 'error' and v2.attempts < 3 and v2.started_at < now() - interval '10 minutes'))
    order by v2.created_at limit greatest(least(coalesce(p_limit, 5), 20), 1)
    for update skip locked
  loop
    update public.declaration_ai_reviews set status = 'running', attempts = attempts + 1, started_at = now() where declaration_id = r.declaration_id;
    v := v || jsonb_build_array(jsonb_build_object('id', r.declaration_id, 'context', private.declaration_ai_context(r.declaration_id)));
  end loop;
  return v;
end $$;

create or replace function public.declaration_ai_result(p_id uuid, p_result jsonb, p_model text, p_error text)
returns int language plpgsql security definer set search_path = '' as $$
declare d public.tax_declarations; a jsonb; v_lvl int; v_max int := 0; v_n int := 0; v_list text; v_name text; v_notify int; v_risque int;
begin
  select * into d from public.tax_declarations where id = p_id;
  if d.id is null then return 0; end if;
  if p_error is not null or p_result is null or jsonb_typeof(p_result) <> 'object' then
    update public.declaration_ai_reviews set status = 'error', error = left(coalesce(p_error, 'Réponse invalide'), 500) where declaration_id = p_id;
    return 0;
  end if;
  v_risque := least(greatest(coalesce((p_result ->> 'risque')::int, 0), 0), 3);
  -- Nouvelle analyse : les anomalies IA non classées sont remplacées.
  delete from public.declaration_alerts where declaration_id = p_id and resolved_at is null and code like 'ia\_%';
  for a in select value from jsonb_array_elements(case when jsonb_typeof(p_result -> 'anomalies') = 'array' then p_result -> 'anomalies' else '[]'::jsonb end) limit 8 loop
    continue when coalesce(trim(a ->> 'titre'), '') = '';
    v_lvl := least(greatest(coalesce((a ->> 'niveau')::int, 1), 1), 3);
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
  v_notify := coalesce((private.setting('alertes_declarations') ->> 'notifier')::int, 3);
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

revoke all on function public.declaration_ai_claim(int, uuid), public.declaration_ai_result(uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.declaration_ai_claim(int, uuid), public.declaration_ai_result(uuid, jsonb, text, text) to service_role;
revoke all on function private.declaration_ai_context(uuid), private.declaration_ai_queue(uuid, text) from public, anon, authenticated;
grant execute on function public.declaration_ai_request(uuid), public.declaration_ai_settings(), public.declaration_ai_settings_save(boolean) to authenticated;

-- Le recontrôle par les règles ne touche plus aux anomalies trouvées par l'IA.
CREATE OR REPLACE FUNCTION private.declaration_check(p_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  d public.tax_declarations; s jsonb; r jsonb; v_lvl int; v_max int := 0;
  v_avg numeric; v_n int; v_pct numeric; v_reg_count int; v_reg_masse bigint; v_reg_charges bigint; v_uses_register boolean;
  v_prev_bal bigint; v_prev public.tax_declarations; v_same int; v_late int; v_seuil bigint;
begin
  select * into d from public.tax_declarations where id = p_id;
  if d.id is null or d.office is not null then return 0; end if;
  -- Les réglages sont lus sans contrôle de permission (appel interne).
  s := private.declaration_alert_defaults();
  declare k text; saved jsonb := coalesce(private.setting('alertes_declarations'), '{}'::jsonb);
  begin
    for k in select jsonb_object_keys(s -> 'regles') loop
      s := jsonb_set(s, array['regles', k], (s -> 'regles' -> k) || coalesce(saved -> 'regles' -> k, '{}'::jsonb));
    end loop;
    s := s || (saved - 'regles');
  end;

  -- On repart de zéro pour les alertes non classées ; celles classées sont conservées.
  delete from public.declaration_alerts where declaration_id = p_id and resolved_at is null and code not like 'ia\_%';

  -- Historique : dernières déclarations actives des semaines précédentes.
  select avg(x.ca), count(*) into v_avg, v_n from (
    select t.ca from public.tax_declarations t where t.company_id = d.company_id and t.period < d.period
      and t.status in ('submitted', 'validated') and not t.no_activity and t.office is null
    order by t.period desc limit (s ->> 'semaines')::int) x;
  select count(*), coalesce(sum(weekly_salary), 0) into v_reg_count, v_reg_masse
  from public.company_employees where company_id = d.company_id and left_at is null
    and (hired_at is null or hired_at <= coalesce(d.period_end, private.period_monday(d.period) + 6));
  select coalesce(sum(amount), 0) into v_reg_charges from public.company_charges where company_id = d.company_id and period = d.period and cancelled_at is null;
  select exists (select 1 from public.company_charges where company_id = d.company_id) into v_uses_register;

  -- 1. « Sans activité » alors que des charges ou des salariés payés figurent au registre.
  r := s -> 'regles' -> 'sans_activite_incoherente';
  if (r ->> 'actif')::boolean and d.no_activity and (v_reg_charges > 0 or v_reg_masse > 0) then
    insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
    values (d.id, d.company_id, d.period, 'sans_activite_incoherente', (r ->> 'niveau')::int,
      'Déclarée « sans activité » alors que le registre montre ' || private.euro(v_reg_charges) || ' de charges et ' || private.euro(v_reg_masse) || ' de salaires hebdomadaires.',
      jsonb_build_object('charges_registre', v_reg_charges, 'salaires_registre', v_reg_masse))
    on conflict do nothing;
  end if;

  -- 2. Chiffre d'affaires nul ou négatif mais des salaires versés.
  r := s -> 'regles' -> 'ca_nul_salaires';
  if (r ->> 'actif')::boolean and not d.no_activity and d.ca <= 0 and d.masse > 0 then
    insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
    values (d.id, d.company_id, d.period, 'ca_nul_salaires', (r ->> 'niveau')::int,
      'Aucun chiffre d’affaires mais ' || private.euro(d.masse) || ' de salaires versés.', jsonb_build_object('ca', d.ca, 'masse', d.masse))
    on conflict do nothing;
  end if;

  -- 3. Masse salariale supérieure au chiffre d'affaires (en % du CA).
  if d.ca > 0 then
    v_pct := round(d.masse * 100.0 / d.ca);
    v_lvl := private.alert_level(s -> 'regles' -> 'masse_sup_ca', v_pct);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'masse_sup_ca', v_lvl, 'Salaires (' || private.euro(d.masse) || ') égaux à ' || v_pct || ' % du chiffre d’affaires (' || private.euro(d.ca) || ').',
        jsonb_build_object('pourcentage', v_pct)) on conflict do nothing;
    end if;
  -- 4. Charges supérieures au chiffre d'affaires.
    v_pct := round(d.charges * 100.0 / d.ca);
    v_lvl := private.alert_level(s -> 'regles' -> 'charges_sup_ca', v_pct);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'charges_sup_ca', v_lvl, 'Charges (' || private.euro(d.charges) || ') égales à ' || v_pct || ' % du chiffre d’affaires (' || private.euro(d.ca) || ').',
        jsonb_build_object('pourcentage', v_pct)) on conflict do nothing;
    end if;
  end if;

  -- 5 et 6. Variation brutale par rapport à la moyenne des semaines précédentes.
  if v_n > 0 and v_avg >= (s ->> 'caMin')::numeric and not d.no_activity then
    if d.ca < v_avg then
      v_pct := round((v_avg - d.ca) * 100.0 / v_avg);
      v_lvl := private.alert_level(s -> 'regles' -> 'baisse_ca', v_pct);
      if v_lvl > 0 then
        insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
        values (d.id, d.company_id, d.period, 'baisse_ca', v_lvl, 'Chiffre d’affaires en baisse de ' || v_pct || ' % par rapport à la moyenne des ' || v_n || ' dernière(s) semaine(s) (' || private.euro(round(v_avg)::bigint) || ').',
          jsonb_build_object('pourcentage', v_pct, 'moyenne', round(v_avg), 'semaines', v_n)) on conflict do nothing;
      end if;
    else
      v_pct := round((d.ca - v_avg) * 100.0 / v_avg);
      v_lvl := private.alert_level(s -> 'regles' -> 'hausse_ca', v_pct);
      if v_lvl > 0 then
        insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
        values (d.id, d.company_id, d.period, 'hausse_ca', v_lvl, 'Chiffre d’affaires en hausse de ' || v_pct || ' % par rapport à la moyenne des ' || v_n || ' dernière(s) semaine(s) (' || private.euro(round(v_avg)::bigint) || ').',
          jsonb_build_object('pourcentage', v_pct, 'moyenne', round(v_avg), 'semaines', v_n)) on conflict do nothing;
      end if;
    end if;
  end if;

  -- 7. Moins de salariés déclarés que de salariés inscrits au registre.
  if v_reg_count > d.nb_salaries and not d.no_activity then
    v_lvl := private.alert_level(s -> 'regles' -> 'salaries_manquants', v_reg_count - d.nb_salaries);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'salaries_manquants', v_lvl, (v_reg_count - d.nb_salaries) || ' salarié(s) inscrit(s) au registre non déclaré(s) (' || d.nb_salaries || ' déclaré(s) sur ' || v_reg_count || ').',
        jsonb_build_object('declares', d.nb_salaries, 'registre', v_reg_count)) on conflict do nothing;
    end if;
  end if;

  -- 8. Salaires déclarés inférieurs aux salaires du registre.
  if v_reg_masse > 0 and d.masse < v_reg_masse and not d.no_activity then
    v_pct := round((v_reg_masse - d.masse) * 100.0 / v_reg_masse);
    v_lvl := private.alert_level(s -> 'regles' -> 'masse_inferieure_registre', v_pct);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'masse_inferieure_registre', v_lvl, 'Salaires déclarés (' || private.euro(d.masse) || ') inférieurs de ' || v_pct || ' % à ceux du registre (' || private.euro(v_reg_masse) || ').',
        jsonb_build_object('pourcentage', v_pct, 'registre', v_reg_masse)) on conflict do nothing;
    end if;
  end if;

  -- 9. Charges déclarées différentes des charges saisies dans le registre de la semaine.
  if v_uses_register and not d.no_activity and greatest(d.charges, v_reg_charges) > 0 and d.charges <> v_reg_charges then
    v_pct := round(abs(d.charges - v_reg_charges) * 100.0 / greatest(d.charges, v_reg_charges));
    v_lvl := private.alert_level(s -> 'regles' -> 'charges_ecart_registre', v_pct);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'charges_ecart_registre', v_lvl, 'Charges déclarées (' || private.euro(d.charges) || ') différentes des charges du registre (' || private.euro(v_reg_charges) || ') : écart de ' || v_pct || ' %.',
        jsonb_build_object('pourcentage', v_pct, 'registre', v_reg_charges)) on conflict do nothing;
    end if;
  end if;

  -- 10. Solde du compte : la hausse ne peut pas dépasser ce que l'entreprise a encaissé.
  if d.account_balance is not null then
    select t.account_balance into v_prev_bal from public.tax_declarations t
    where t.company_id = d.company_id and t.period < d.period and t.status in ('submitted', 'validated') and t.account_balance is not null
    order by t.period desc limit 1;
    if v_prev_bal is not null and d.account_balance - v_prev_bal > greatest(d.ca, 0) + (s ->> 'caMin')::bigint then
      v_pct := case when d.ca > 0 then round((d.account_balance - v_prev_bal) * 100.0 / d.ca) else 999 end;
      v_lvl := private.alert_level(s -> 'regles' -> 'solde_incoherent', v_pct);
      if v_lvl > 0 then
        insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
        values (d.id, d.company_id, d.period, 'solde_incoherent', v_lvl, 'Le solde du compte a augmenté de ' || private.euro(d.account_balance - v_prev_bal) || ' pour un chiffre d’affaires de ' || private.euro(d.ca) || ' : revenus non déclarés ?',
          jsonb_build_object('hausse', d.account_balance - v_prev_bal, 'solde_precedent', v_prev_bal)) on conflict do nothing;
      end if;
    end if;
  end if;

  -- 11. Même chiffre d'affaires plusieurs semaines de suite.
  r := s -> 'regles' -> 'ca_repetitif';
  if (r ->> 'actif')::boolean and d.ca <> 0 then
    select count(*) into v_same from (select t.ca from public.tax_declarations t where t.company_id = d.company_id and t.period < d.period
      and t.status in ('submitted', 'validated') order by t.period desc limit greatest(coalesce((r ->> 'nombre')::int, 3) - 1, 1)) x where x.ca = d.ca;
    if v_same >= greatest(coalesce((r ->> 'nombre')::int, 3) - 1, 1) then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'ca_repetitif', (r ->> 'niveau')::int, 'Chiffre d’affaires identique (' || private.euro(d.ca) || ') ' || (v_same + 1) || ' semaines de suite.',
        jsonb_build_object('semaines', v_same + 1)) on conflict do nothing;
    end if;
  end if;

  -- 12. Rectificative qui fait baisser le chiffre d'affaires.
  if d.supersedes_id is not null then
    select * into v_prev from public.tax_declarations where id = d.supersedes_id;
    if v_prev.ca > 0 and d.ca < v_prev.ca then
      v_pct := round((v_prev.ca - d.ca) * 100.0 / v_prev.ca);
      v_lvl := private.alert_level(s -> 'regles' -> 'rectif_baisse', v_pct);
      if v_lvl > 0 then
        insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
        values (d.id, d.company_id, d.period, 'rectif_baisse', v_lvl, 'Rectificative : chiffre d’affaires ramené de ' || private.euro(v_prev.ca) || ' à ' || private.euro(d.ca) || ' (−' || v_pct || ' %).',
          jsonb_build_object('pourcentage', v_pct, 'avant', v_prev.ca)) on conflict do nothing;
      end if;
    end if;
  end if;

  -- 13. Retards répétés sur les 8 dernières semaines (celle-ci comprise).
  if d.late then
    select count(distinct t.period) into v_late from public.tax_declarations t where t.company_id = d.company_id and t.late
      and t.period > private.period_add(d.period, -8) and t.period <= d.period and t.status <> 'rejected';
    v_lvl := private.alert_level(s -> 'regles' -> 'retards_repetes', v_late);
    if v_lvl > 0 then
      insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
      values (d.id, d.company_id, d.period, 'retards_repetes', v_lvl, v_late || ' déclarations en retard sur les 8 dernières semaines.', jsonb_build_object('retards', v_late)) on conflict do nothing;
    end if;
  end if;

  -- 14. Charges importantes déclarées sans justificatif (seuil fixé dans les règles fiscales).
  r := s -> 'regles' -> 'charges_non_justifiees';
  select nullif(v.params ->> 'justifSeuil', '')::bigint into v_seuil from public.tax_rule_versions v where v.id = d.rule_version_id;
  if coalesce((r ->> 'actif')::boolean, false) and v_seuil is not null and d.charges > 0 and d.charges >= v_seuil
     and jsonb_array_length(coalesce(d.justificatifs, '[]'::jsonb)) = 0 then
    insert into public.declaration_alerts(declaration_id, company_id, period, code, level, message, details)
    values (d.id, d.company_id, d.period, 'charges_non_justifiees', coalesce((r ->> 'niveau')::int, 2),
      'Charges de ' || private.euro(d.charges) || ' déclarées sans justificatif (obligatoire à partir de ' || private.euro(v_seuil) || ').',
      jsonb_build_object('charges', d.charges, 'seuil', v_seuil)) on conflict do nothing;
  end if;

  select coalesce(max(level), 0) into v_max from public.declaration_alerts where declaration_id = p_id and resolved_at is null;
  return v_max;
end $function$;


-- Analyse planifiée toutes les 2 minutes (si pg_cron et le secret du planificateur existent).
do $$
declare v_url text;
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select substring(command from 'https://[a-z0-9]+\.supabase\.co') from cron.job where command like '%/functions/v1/%' limit 1$q$ into v_url;
    if v_url is not null and not exists (select 1 from cron.job where jobname = 'declaration-ai') then
      perform cron.schedule('declaration-ai', '*/2 * * * *', format($c$ select net.http_post(url := %L, headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret'), 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000) $c$, v_url || '/functions/v1/declaration-ai'));
    end if;
  end if;
end $$;
