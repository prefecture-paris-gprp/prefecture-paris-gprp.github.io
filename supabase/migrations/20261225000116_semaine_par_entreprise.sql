-- Semaine déclarée propre à chaque entreprise : du lundi au dimanche par défaut, ou par
-- exemple du vendredi au jeudi. La déclaration reste à faire le dimanche (mêmes dates
-- limites, relances, échéances) : seule la plage de dates couverte change. La semaine
-- déclarée se termine toujours avant ce dimanche (ex. vendredi → jeudi : du vendredi de
-- la semaine précédente au jeudi). Les dates sont figées dans chaque déclaration.

alter table public.companies add column if not exists week_start smallint not null default 1 check (week_start between 1 and 7);
alter table public.tax_declarations add column if not exists period_start date, add column if not exists period_end date;

-- Dernier jour couvert par la période (semaine ISO p_period) pour un début de semaine p_ws
-- (1 = lundi … 7 = dimanche) : le dernier « veille de p_ws » au plus tard le dimanche.
create or replace function private.period_end_for(p_period text, p_ws int) returns date language sql immutable set search_path = '' as $$
  select private.period_monday(p_period) + ((coalesce(p_ws, 1) + 5) % 7)
$$;
create or replace function private.company_period_bounds(p_company uuid, p_period text) returns table(period_start date, period_end date)
language sql stable security definer set search_path = '' as $$
  select private.period_end_for(p_period, c.week_start) - 6, private.period_end_for(p_period, c.week_start)
  from public.companies c where c.id = p_company
$$;
-- Période (AAAA-Snn) qui couvre une date pour l'entreprise.
create or replace function private.company_period_of_date(p_company uuid, p_day date) returns text language sql stable security definer set search_path = '' as $$
  select to_char(p_day + (6 - ((coalesce((select week_start from public.companies where id = p_company), 1) + 5) % 7)), 'IYYY-"S"IW')
$$;

-- Dates figées à la déclaration ; une rectificative reprend celles de la version d'origine.
create or replace function private.declaration_bounds() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.period_start is null or new.period_end is null then
    select d.period_start, d.period_end into new.period_start, new.period_end from public.tax_declarations d
    where d.company_id = new.company_id and d.period = new.period and d.period_start is not null order by d.version limit 1;
    if new.period_start is null then
      select b.period_start, b.period_end into new.period_start, new.period_end from private.company_period_bounds(new.company_id, new.period) b;
    end if;
    if new.period_start is null then new.period_start := private.period_monday(new.period); new.period_end := new.period_start + 6; end if;
  end if;
  return new;
end $$;
drop trigger if exists tax_declarations_bounds on public.tax_declarations;
create trigger tax_declarations_bounds before insert on public.tax_declarations for each row execute function private.declaration_bounds();

-- Déclarations existantes : semaine du lundi au dimanche.
select set_config('app.import', 'on', true);
update public.tax_declarations set period_start = private.period_monday(period), period_end = private.period_monday(period) + 6 where period_start is null;
select set_config('app.import', '', true);

-- Réglage par la Préfecture (journalisé).
create or replace function public.company_set_week_start(p_company uuid, p_week_start int, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old int;
begin
  perform private.require_perm('companies.manage');
  if p_week_start is null or p_week_start not between 1 and 7 then raise exception 'Jour de début invalide' using errcode = '22023'; end if;
  select week_start into v_old from public.companies where id = p_company for update;
  if not found then raise exception 'Entreprise introuvable' using errcode = 'P0002'; end if;
  if v_old = p_week_start then return; end if;
  update public.companies set week_start = p_week_start where id = p_company;
  perform private.audit('company_set_week_start', 'companies', p_company::text, jsonb_build_object('week_start', v_old),
    jsonb_build_object('week_start', p_week_start), 'entreprises', p_reason);
end $$;

revoke all on function private.period_end_for(text, int), private.company_period_bounds(uuid, text), private.company_period_of_date(uuid, date),
  private.declaration_bounds(), public.company_set_week_start(uuid, int, text) from public, anon;
grant execute on function public.company_set_week_start(uuid, int, text) to authenticated;

-- Contrôle des déclarations (salariés embauchés pendant la période) et registre des charges : semaine de l'entreprise.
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
  delete from public.declaration_alerts where declaration_id = p_id and resolved_at is null;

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
end $function$

;

create or replace function public.company_charge_add(p_company uuid, p_spent_on date, p_category text, p_label text, p_amount bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.can_manage_company_books(p_company) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if p_spent_on is null or p_spent_on > (now() at time zone 'Europe/Paris')::date then raise exception 'Date invalide' using errcode = '22023'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Montant strictement positif requis' using errcode = '22023'; end if;
  insert into public.company_charges(company_id, period, spent_on, category, label, amount, created_by, created_by_name)
  values (p_company, private.company_period_of_date(p_company, p_spent_on), p_spent_on, p_category, trim(p_label), p_amount,
    auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('company_charge_add', 'company_charges', v_id::text, null,
    jsonb_build_object('company_id', p_company, 'label', p_label, 'amount', p_amount, 'date', p_spent_on), 'entreprises');
  return v_id;
end $$;
