-- Fiscalité : plafond des charges déductibles et justificatifs de charges.
--
-- * Règle « chargesPlafondPct » : les charges déductibles ne peuvent pas dépasser
--   ce pourcentage du chiffre d'affaires, sauf si des justificatifs sont joints.
--   Le surplus n'est pas déduit du résultat imposable (détail conservé dans la déclaration).
-- * Règle « justifSeuil » : au-delà de ce montant de charges, un justificatif est attendu ;
--   sinon une alerte « charges_non_justifiees » est levée pour les agents des finances.
-- * Les justificatifs sont déposés dans le bucket privé « justificatifs »
--   (dossier = identifiant de l'entreprise) et référencés dans tax_declarations.justificatifs.
-- Rétrocompatible : les nouveaux paramètres des RPC ont une valeur par défaut.

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('justificatifs', 'justificatifs', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

alter table public.tax_declarations add column if not exists justificatifs jsonb not null default '[]'::jsonb;

-- Entreprise propriétaire d'un fichier (null si le chemin est invalide).
create or replace function private.justif_company(p_name text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$'
    then split_part(p_name, '/', 1)::uuid end
$$;

create policy justificatifs_read on storage.objects for select to authenticated
  using (bucket_id = 'justificatifs' and (private.can_declare(private.justif_company(name))
    or private.has_any_perm(array['finance.declarations', 'finance.read'])));
create policy justificatifs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'justificatifs' and private.justif_company(name) is not null
    and private.can_declare(private.justif_company(name)));

-- Valide la liste des justificatifs transmise au dépôt : [{path, name, size}].
create or replace function private.declaration_files(p_company uuid, p_files jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f jsonb; v_out jsonb := '[]'::jsonb;
begin
  if p_files is null or p_files = 'null'::jsonb then return v_out; end if;
  if jsonb_typeof(p_files) <> 'array' then raise exception 'Justificatifs invalides' using errcode = '22023'; end if;
  if jsonb_array_length(p_files) > 10 then raise exception 'Dix justificatifs au maximum' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p_files) loop
    if private.justif_company(f ->> 'path') is distinct from p_company
       or not exists (select 1 from storage.objects o where o.bucket_id = 'justificatifs' and o.name = f ->> 'path') then
      raise exception 'Justificatif introuvable : %', coalesce(f ->> 'name', f ->> 'path') using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_object('path', f ->> 'path',
      'name', left(coalesce(nullif(trim(f ->> 'name'), ''), 'justificatif'), 120),
      'size', (select (o.metadata ->> 'size')::bigint from storage.objects o where o.bucket_id = 'justificatifs' and o.name = f ->> 'path'));
  end loop;
  return v_out;
end $$;

CREATE OR REPLACE FUNCTION private.compute_declaration(p_params jsonb, p_ca bigint, p_charges bigint, p_salaries jsonb, p_exo jsonb, p_maj_pct numeric, p_credit bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
    declare
v_masse bigint; v_resultat bigint; v_is jsonb; v_cot jsonb := jsonb_build_object('total', 0, 'tranches', '[]'::jsonb);
v_cot_base text := coalesce(p_params ->> 'baremeCotBase', 'individuel');
s jsonb; v_one jsonb; v_sal_rows jsonb := '[]'::jsonb;
v_impot_brut bigint; v_cot_brut bigint; v_impot bigint; v_cotis bigint;
v_f numeric; v_tis numeric; v_tcot numeric; v_mis bigint := 0; v_mcot bigint := 0;
v_maj bigint; v_exo_out jsonb := null;
v_plaf_pct numeric := nullif(p_params ->> 'chargesPlafondPct', '')::numeric;
v_justifie boolean := coalesce((p_params ->> '_justifie')::boolean, false);
v_plafond bigint := null; v_ded bigint := p_charges;
begin
-- Chiffre d'affaires négatif autorisé (activité déficitaire) ; charges positives.
if p_charges < 0 then
raise exception 'Charges négatives interdites' using errcode = '22023';
end if;
select coalesce(sum((x ->> 'salaire')::bigint), 0) into v_masse from jsonb_array_elements(coalesce(p_salaries, '[]')) x;
if exists (select 1 from jsonb_array_elements(coalesce(p_salaries, '[]')) x where (x ->> 'salaire')::bigint < 0) then
raise exception 'Salaire négatif interdit' using errcode = '22023';
end if;
-- Plafond des charges déductibles (en % du CA), levé si des justificatifs sont joints.
if v_plaf_pct is not null then
v_plafond := round(greatest(p_ca, 0) * v_plaf_pct / 100);
if not v_justifie then v_ded := least(p_charges, v_plafond); end if;
end if;
v_resultat := p_ca - v_ded - v_masse;
v_is := private.progressive(v_resultat, p_params -> 'baremeIS');
v_impot_brut := (v_is ->> 'total')::bigint;

if v_cot_base = 'masse' then
v_cot := private.progressive(v_masse, p_params -> 'baremeCot');
else
for s in select * from jsonb_array_elements(coalesce(p_salaries, '[]')) loop
v_one := private.progressive((s ->> 'salaire')::numeric, p_params -> 'baremeCot');
v_cot := jsonb_build_object('total', (v_cot ->> 'total')::bigint + (v_one ->> 'total')::bigint,
'tranches', private.merge_tranches(v_cot -> 'tranches', v_one -> 'tranches'));
v_sal_rows := v_sal_rows || jsonb_build_object('nom', s ->> 'nom', 'salaire', (s ->> 'salaire')::bigint,
'cotisation', (v_one ->> 'total')::bigint,
'taux', case when (s ->> 'salaire')::numeric > 0
then round((v_one ->> 'total')::numeric * 100 / (s ->> 'salaire')::numeric, 2) else 0 end);
end loop;
end if;
v_cot_brut := (v_cot ->> 'total')::bigint;

v_impot := v_impot_brut; v_cotis := v_cot_brut;
if p_exo is not null then
v_f := case when (p_exo ->> 'degressif')::boolean
then ((p_exo ->> 'sur')::numeric - (p_exo ->> 'rang')::numeric + 1) / (p_exo ->> 'sur')::numeric
else 1 end;
v_tis := round((p_exo ->> 'exoIS')::numeric * v_f, 1);
v_tcot := round((p_exo ->> 'exoCot')::numeric * v_f, 1);
v_mis := round(v_impot_brut * v_tis / 100);
v_mcot := round(v_cot_brut * v_tcot / 100);
v_impot := v_impot_brut - v_mis;
v_cotis := v_cot_brut - v_mcot;
v_exo_out := jsonb_build_object('rang', (p_exo ->> 'rang')::int, 'sur', (p_exo ->> 'sur')::int,
'fin', p_exo ->> 'fin', 'degressif', (p_exo ->> 'degressif')::boolean,
'tauxIS', v_tis, 'tauxCot', v_tcot, 'impotBrut', v_impot_brut, 'cotisationsBrutes', v_cot_brut,
'montantIS', v_mis, 'montantCot', v_mcot);
end if;

v_maj := round((v_impot + v_cotis) * coalesce(p_maj_pct, 0) / 100);
return jsonb_build_object(
'ca', p_ca, 'charges', p_charges, 'chargesDeductibles', v_ded, 'chargesNonDeductibles', p_charges - v_ded,
'plafondCharges', v_plafond, 'justifie', v_justifie, 'masse', v_masse, 'resultat', v_resultat,
'nbSalaries', jsonb_array_length(coalesce(p_salaries, '[]')),
'impotBrut', v_impot_brut, 'cotisationsBrutes', v_cot_brut,
'impot', v_impot, 'cotisations', v_cotis,
'tauxIS', case when v_resultat > 0 then round(v_impot_brut::numeric * 100 / v_resultat, 2) else 0 end,
'tauxCot', case when v_masse > 0 then round(v_cot_brut::numeric * 100 / v_masse, 2) else 0 end,
'majPct', coalesce(p_maj_pct, 0), 'majoration', v_maj, 'credit', coalesce(p_credit, 0),
'total', v_impot + v_cotis + v_maj - coalesce(p_credit, 0),
'exoneration', v_exo_out,
'detail', jsonb_build_object('is', v_is -> 'tranches', 'cot', v_cot -> 'tranches',
'cotBase', v_cot_base, 'salaries', v_sal_rows,
'chargesDeductibles', v_ded, 'chargesNonDeductibles', p_charges - v_ded,
'plafondPct', v_plaf_pct, 'plafondCharges', v_plafond, 'justifie', v_justifie));
end $function$;

CREATE OR REPLACE FUNCTION private.validate_tax_params(p jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare k text; b text; t jsonb; prev numeric; n int; i int := 0;
begin
foreach k in array array['majoration', 'majorationOffice', 'majorationImpaye', 'exoIS', 'exoCot'] loop
if p ? k and ((p ->> k)::numeric < 0 or (p ->> k)::numeric > 100) then
raise exception 'Paramètre % : pourcentage entre 0 et 100 attendu', k using errcode = '22023';
end if;
end loop;
foreach k in array array['delaiJours', 'delaiPaiementJours', 'exoPeriodes'] loop
if p ? k and ((p ->> k)::numeric < 0 or (p ->> k)::numeric > 60 or (p ->> k)::numeric <> floor((p ->> k)::numeric)) then
raise exception 'Paramètre % : nombre entier de jours/semaines entre 0 et 60 attendu', k using errcode = '22023';
end if;
end loop;
if nullif(p ->> 'chargesPlafondPct', '') is not null and ((p ->> 'chargesPlafondPct')::numeric <= 0 or (p ->> 'chargesPlafondPct')::numeric > 1000) then
raise exception 'Plafond des charges : pourcentage du CA entre 1 et 1000 attendu' using errcode = '22023';
end if;
if nullif(p ->> 'justifSeuil', '') is not null and ((p ->> 'justifSeuil')::numeric < 0 or (p ->> 'justifSeuil')::numeric <> floor((p ->> 'justifSeuil')::numeric)) then
raise exception 'Seuil des justificatifs : montant entier positif attendu' using errcode = '22023';
end if;
if coalesce(p ->> 'baremeCotBase', 'individuel') not in ('individuel', 'masse') then
raise exception 'Base des cotisations invalide' using errcode = '22023';
end if;
if p ? 'debutSuivi' and (p ->> 'debutSuivi') !~ '^[0-9]{4}-S[0-9]{2}$' then
raise exception 'Début du suivi : format AAAA-Snn attendu' using errcode = '22023';
end if;
foreach b in array array['baremeIS', 'baremeCot'] loop
if jsonb_typeof(p -> b) <> 'array' or jsonb_array_length(p -> b) = 0 then
raise exception 'Barème % : au moins une tranche est requise', b using errcode = '22023';
end if;
n := jsonb_array_length(p -> b); prev := null; i := 0;
for t in select * from jsonb_array_elements(p -> b) loop
i := i + 1;
if (t ->> 'taux') is null or (t ->> 'taux')::numeric < 0 or (t ->> 'taux')::numeric > 100 then
raise exception 'Barème %, tranche % : taux entre 0 et 100 attendu', b, i using errcode = '22023';
end if;
if i < n and nullif(t ->> 'jusqua', '') is null then
raise exception 'Barème %, tranche % : seule la dernière tranche peut être illimitée', b, i using errcode = '22023';
end if;
if i = n and nullif(t ->> 'jusqua', '') is not null then
raise exception 'Barème % : la dernière tranche doit être illimitée', b using errcode = '22023';
end if;
if nullif(t ->> 'jusqua', '') is not null then
if (t ->> 'jusqua')::numeric <= coalesce(prev, 0) then
raise exception 'Barème %, tranche % : les seuils doivent être croissants et positifs', b, i using errcode = '22023';
end if;
prev := (t ->> 'jusqua')::numeric;
end if;
end loop;
end loop;
end $function$;

CREATE OR REPLACE FUNCTION private.declaration_alert_defaults()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select '{
    "semaines": 4,
    "caMin": 10000,
    "notifier": 3,
    "regles": {
"sans_activite_incoherente": {"actif": true, "niveau": 2},
"ca_nul_salaires":           {"actif": true, "niveau": 2},
"masse_sup_ca":              {"actif": true, "attention": 100, "grave": 200},
"charges_sup_ca":            {"actif": true, "attention": 100, "grave": 200},
"baisse_ca":                 {"actif": true, "attention": 50, "grave": 80},
"hausse_ca":                 {"actif": true, "info": 300},
"salaries_manquants":        {"actif": true, "attention": 1, "grave": 3},
"masse_inferieure_registre": {"actif": true, "attention": 20, "grave": 50},
"charges_ecart_registre":    {"actif": true, "attention": 20, "grave": 50},
"solde_incoherent":          {"actif": true, "attention": 100, "grave": 200},
"ca_repetitif":              {"actif": true, "niveau": 1, "nombre": 3},
"rectif_baisse":             {"actif": true, "attention": 30, "grave": 60},
"retards_repetes":           {"actif": true, "attention": 3, "grave": 5},
"charges_non_justifiees":    {"actif": true, "niveau": 2}
    }
  }'::jsonb
$function$;

drop function private.prepare_declaration(uuid, text, bigint, bigint, jsonb, boolean);
CREATE OR REPLACE FUNCTION private.prepare_declaration(p_company uuid, p_period text, p_ca bigint, p_charges bigint, p_salaries jsonb, p_open_exo boolean, p_justified boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
r public.tax_rule_versions := private.current_tax_rules();
v_deadline timestamptz; v_late boolean; v_exo jsonb; v_calc jsonb; v_clean jsonb;
begin
if r.id is null then raise exception 'Aucune règle fiscale configurée' using errcode = '55000'; end if;
if p_period < coalesce(r.params ->> 'debutSuivi', '0000-S00') then
raise exception 'Période antérieure au début du suivi fiscal (%)', r.params ->> 'debutSuivi' using errcode = '22023';
end if;
if now() < (private.period_monday(p_period) + 7)::timestamp at time zone 'Europe/Paris' then
raise exception 'La période % n''est pas encore close', p_period using errcode = '22023';
end if;
-- Normalisation et validation des salariés
select coalesce(jsonb_agg(jsonb_build_object('nom', trim(x ->> 'nom'), 'salaire', (x ->> 'salaire')::bigint,
'employee_id', x ->> 'employee_id')), '[]'::jsonb)
into v_clean from jsonb_array_elements(coalesce(p_salaries, '[]')) x;
if exists (select 1 from jsonb_array_elements(v_clean) x where coalesce(x ->> 'nom', '') = '') then
raise exception 'Chaque salarié doit avoir un nom' using errcode = '22023';
end if;
v_deadline := private.period_deadline(p_period, (r.params ->> 'delaiJours')::int);
v_late := now() >= v_deadline;
v_exo := private.exemption_for(p_company, p_period, r.params, p_open_exo);
v_calc := private.compute_declaration(r.params || jsonb_build_object('_justifie', coalesce(p_justified, false)), p_ca, p_charges, v_clean, v_exo,
case when v_late then (r.params ->> 'majoration')::numeric else 0 end);
return v_calc || jsonb_build_object('late', v_late, 'deadline', v_deadline, 'ruleVersionId', r.id,
'ruleVersion', r.version, 'justifSeuil', r.params -> 'justifSeuil', 'period', p_period, 'salariesInput', v_clean);
end $function$;
revoke all on function private.prepare_declaration(uuid, text, bigint, bigint, jsonb, boolean, boolean) from public;
grant execute on function private.prepare_declaration(uuid, text, bigint, bigint, jsonb, boolean, boolean) to authenticated, service_role;

drop function public.declaration_preview(uuid, text, bigint, bigint, jsonb);
CREATE OR REPLACE FUNCTION public.declaration_preview(p_company uuid, p_period text, p_ca bigint, p_charges bigint, p_salaries jsonb, p_justified boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    begin
    if not private.can_declare(p_company) then raise exception 'Permission refusée' using errcode = '42501'; end if;
    return private.prepare_declaration(p_company, p_period, p_ca, p_charges, p_salaries, false, coalesce(p_justified, false));
    end $function$;
revoke all on function public.declaration_preview(uuid, text, bigint, bigint, jsonb, boolean) from public, anon;
grant execute on function public.declaration_preview(uuid, text, bigint, bigint, jsonb, boolean) to authenticated;

drop function public.declaration_submit(uuid, text, bigint, bigint, jsonb, text, text, boolean, uuid, bigint);
CREATE OR REPLACE FUNCTION public.declaration_submit(p_company uuid, p_period text, p_ca bigint, p_charges bigint, p_salaries jsonb, p_declarant text, p_note text DEFAULT NULL::text, p_no_activity boolean DEFAULT false, p_rectifies uuid DEFAULT NULL::uuid, p_balance bigint DEFAULT NULL::bigint, p_justificatifs jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
    declare
    v_calc jsonb; v_id uuid; v_prev public.tax_declarations; v_version int := 1; v_company public.companies; v_files jsonb;
    begin
    if not private.can_declare(p_company) then raise exception 'Permission refusée' using errcode = '42501'; end if;
    select * into v_company from public.companies where id = p_company for update;
    if not found then raise exception 'Entreprise introuvable' using errcode = 'P0002'; end if;
    if coalesce(trim(p_declarant), '') = '' then raise exception 'Nom du déclarant obligatoire' using errcode = '22023'; end if;
    if p_no_activity and (p_ca <> 0 or p_charges <> 0 or jsonb_array_length(coalesce(p_salaries, '[]')) > 0) then
    raise exception 'Une déclaration « sans activité » doit avoir des montants nuls' using errcode = '22023';
    end if;

    if p_rectifies is not null then
    select * into v_prev from public.tax_declarations where id = p_rectifies and company_id = p_company for update;
    if v_prev.id is null or v_prev.period <> p_period then
    raise exception 'Déclaration rectifiée introuvable pour cette période' using errcode = 'P0002';
    end if;
    if v_prev.status not in ('submitted', 'validated') then
    raise exception 'Seule une déclaration active peut être rectifiée' using errcode = '22023';
    end if;
    v_version := v_prev.version + 1;
    elsif exists (select 1 from public.tax_declarations where company_id = p_company and period = p_period
    and status in ('submitted', 'validated')) then
    raise exception 'Une déclaration existe déjà pour %. Déposer une déclaration rectificative.', p_period using errcode = '23505';
    end if;

    v_files := private.declaration_files(p_company, p_justificatifs);
    v_calc := private.prepare_declaration(p_company, p_period, p_ca, p_charges, p_salaries, true, jsonb_array_length(v_files) > 0);
    if v_prev.id is not null then
    update public.tax_declarations set status = 'superseded' where id = v_prev.id;
    update public.tax_assessments set status = 'remplacee' where declaration_id = v_prev.id and status = 'a_payer';
    end if;

    insert into public.tax_declarations(ref, company_id, period, version, supersedes_id, rectificative, late, no_activity,
    ca, charges, masse, nb_salaries, resultat, impot_brut, impot, cotisations_brutes, cotisations, maj_pct, majoration,
    credit, total, taux_is, taux_cot, detail, salaries, exoneration, rule_version_id, declarant_name, note,
    submitted_by, deadline, account_balance, justificatifs)
    values (private.new_ref('DF'), p_company, p_period, v_version, v_prev.id, v_prev.id is not null,
    (v_calc ->> 'late')::boolean, coalesce(p_no_activity, false),
    p_ca, p_charges, (v_calc ->> 'masse')::bigint, (v_calc ->> 'nbSalaries')::int, (v_calc ->> 'resultat')::bigint,
    (v_calc ->> 'impotBrut')::bigint, (v_calc ->> 'impot')::bigint, (v_calc ->> 'cotisationsBrutes')::bigint,
    (v_calc ->> 'cotisations')::bigint, (v_calc ->> 'majPct')::numeric, (v_calc ->> 'majoration')::bigint,
    (v_calc ->> 'credit')::bigint, (v_calc ->> 'total')::bigint, (v_calc ->> 'tauxIS')::numeric,
    (v_calc ->> 'tauxCot')::numeric, v_calc -> 'detail', v_calc -> 'salariesInput', nullif(v_calc -> 'exoneration', 'null'::jsonb),
    (v_calc ->> 'ruleVersionId')::uuid, trim(p_declarant), p_note, auth.uid(), (v_calc ->> 'deadline')::timestamptz, p_balance, v_files)
    returning id into v_id;
    if p_balance is not null then
    insert into public.company_balances(company_id, balance, note, declaration_id, created_by)
    values (p_company, p_balance, 'Déclaré avec ' || p_period, v_id, auth.uid());
    end if;

    perform private.audit(case when v_prev.id is null then 'declaration_submit' else 'declaration_rectify' end,
    'tax_declarations', v_id::text, case when v_prev.id is not null then to_jsonb(v_prev) end,
    jsonb_build_object('period', p_period, 'total', v_calc -> 'total', 'late', v_calc -> 'late'), 'fiscalite');
    perform private.notify_perm('finance.declarations', 'fiscalite',
    'Nouvelle déclaration ' || v_company.name || ' (' || p_period || ')', null, '/fiscalite/declarations/' || v_id,
    'normal', 'tax_declarations', v_id::text, 'decl-' || v_id);
    if (v_calc ->> 'late')::boolean and (v_calc ->> 'majoration')::bigint > 0 then
    perform private.enqueue_discord('penalite_retard', 'penalite-retard-' || v_id, p_company,
    'Une majoration pour dépôt tardif a été appliquée à la déclaration ' || p_period
    || ' de ' || v_company.name || '. Consultez votre espace entreprise.', '/entreprise/' || p_company);
    end if;
    return v_id;
    end $function$;
revoke all on function public.declaration_submit(uuid, text, bigint, bigint, jsonb, text, text, boolean, uuid, bigint, jsonb) from public, anon;
grant execute on function public.declaration_submit(uuid, text, bigint, bigint, jsonb, text, text, boolean, uuid, bigint, jsonb) to authenticated;

revoke all on function private.declaration_files(uuid, jsonb) from public;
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
    and (hired_at is null or hired_at <= private.period_monday(d.period) + 6);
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

notify pgrst, 'reload schema';
