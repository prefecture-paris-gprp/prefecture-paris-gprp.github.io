-- Règles fiscales : catégories d'impôts personnalisées (« autresImpots »).
--
-- Chaque catégorie publiée dans les règles fiscales est calculée à chaque déclaration,
-- en plus de l'impôt sur le bénéfice et des cotisations :
--   * assiette : ca | benefice | charges | masse | salarie (chaque salaire) | aucune (forfait par semaine d'activité)
--   * calcul   : taux (pourcentage fixe) | bareme (progressif par tranches) | forfait (montant fixe)
--   * seuil    : facultatif, la catégorie n'est due que si l'assiette atteint ce montant
--   * exonerable : l'exonération de démarrage (taux « impôt ») s'applique aussi
-- Le détail est enregistré dans tax_declarations.detail -> 'autres' ; le total dû l'inclut,
-- et la majoration de retard s'applique à l'ensemble. Les déclarations déjà déposées ne changent pas.

-- ── Validation ───────────────────────────────────────────────────────────────
create or replace function private.validate_bareme(p_name text, p_rows jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare t jsonb; prev numeric; n int; i int := 0;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'Barème % : au moins une tranche est requise', p_name using errcode = '22023';
  end if;
  n := jsonb_array_length(p_rows);
  for t in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    if (t ->> 'taux') is null or (t ->> 'taux')::numeric < 0 or (t ->> 'taux')::numeric > 100 then
      raise exception 'Barème %, tranche % : taux entre 0 et 100 attendu', p_name, i using errcode = '22023';
    end if;
    if i < n and nullif(t ->> 'jusqua', '') is null then
      raise exception 'Barème %, tranche % : seule la dernière tranche peut être illimitée', p_name, i using errcode = '22023';
    end if;
    if i = n and nullif(t ->> 'jusqua', '') is not null then
      raise exception 'Barème % : la dernière tranche doit être illimitée', p_name using errcode = '22023';
    end if;
    if nullif(t ->> 'jusqua', '') is not null then
      if (t ->> 'jusqua')::numeric <= coalesce(prev, 0) then
        raise exception 'Barème %, tranche % : les seuils doivent être croissants et positifs', p_name, i using errcode = '22023';
      end if;
      prev := (t ->> 'jusqua')::numeric;
    end if;
  end loop;
end $$;

create or replace function private.validate_tax_params(p jsonb) returns void
language plpgsql immutable set search_path = '' as $$
declare k text; b text; x jsonb; v_nom text; v_ids text[] := '{}'; v_id text;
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
    perform private.validate_bareme(b, p -> b);
  end loop;

  -- Catégories d'impôts personnalisées.
  if p ? 'autresImpots' and jsonb_typeof(p -> 'autresImpots') <> 'null' then
    if jsonb_typeof(p -> 'autresImpots') <> 'array' then
      raise exception 'Autres impôts : liste attendue' using errcode = '22023';
    end if;
    if jsonb_array_length(p -> 'autresImpots') > 20 then
      raise exception 'Autres impôts : 20 catégories au plus' using errcode = '22023';
    end if;
    for x in select * from jsonb_array_elements(p -> 'autresImpots') loop
      v_nom := coalesce(trim(x ->> 'nom'), '');
      if length(v_nom) not between 2 and 60 then
        raise exception 'Autres impôts : chaque catégorie doit avoir un nom (2 à 60 caractères)' using errcode = '22023';
      end if;
      v_id := x ->> 'id';
      if coalesce(v_id, '') !~ '^[a-z0-9][a-z0-9-]{0,39}$' then
        raise exception 'Impôt « % » : identifiant invalide', v_nom using errcode = '22023';
      end if;
      if v_id = any(v_ids) then
        raise exception 'Impôt « % » : identifiant en double', v_nom using errcode = '22023';
      end if;
      v_ids := v_ids || v_id;
      if length(coalesce(x ->> 'description', '')) > 300 then
        raise exception 'Impôt « % » : description de 300 caractères au plus', v_nom using errcode = '22023';
      end if;
      if coalesce(x ->> 'assiette', '') not in ('ca', 'benefice', 'charges', 'masse', 'salarie', 'aucune') then
        raise exception 'Impôt « % » : assiette invalide', v_nom using errcode = '22023';
      end if;
      if coalesce(x ->> 'calcul', '') not in ('taux', 'bareme', 'forfait') then
        raise exception 'Impôt « % » : mode de calcul invalide', v_nom using errcode = '22023';
      end if;
      if x ->> 'assiette' = 'aucune' and x ->> 'calcul' <> 'forfait' then
        raise exception 'Impôt « % » : sans assiette, seul un forfait est possible', v_nom using errcode = '22023';
      end if;
      if x ->> 'calcul' = 'taux' and (nullif(x ->> 'taux', '') is null or (x ->> 'taux')::numeric < 0 or (x ->> 'taux')::numeric > 100) then
        raise exception 'Impôt « % » : taux entre 0 et 100 attendu', v_nom using errcode = '22023';
      end if;
      if x ->> 'calcul' = 'forfait' and (nullif(x ->> 'montant', '') is null or (x ->> 'montant')::numeric < 0
          or (x ->> 'montant')::numeric <> floor((x ->> 'montant')::numeric) or (x ->> 'montant')::numeric > 100000000) then
        raise exception 'Impôt « % » : montant forfaitaire entier positif attendu', v_nom using errcode = '22023';
      end if;
      if x ->> 'calcul' = 'bareme' then
        perform private.validate_bareme(v_nom, x -> 'bareme');
      end if;
      if nullif(x ->> 'seuil', '') is not null and ((x ->> 'seuil')::numeric < 0 or (x ->> 'seuil')::numeric <> floor((x ->> 'seuil')::numeric)) then
        raise exception 'Impôt « % » : seuil entier positif attendu', v_nom using errcode = '22023';
      end if;
    end loop;
  end if;
end $$;

-- ── Calcul d'une catégorie sur une base ──────────────────────────────────────
create or replace function private.other_tax_amount(p_tax jsonb, p_base numeric) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_seuil numeric := nullif(p_tax ->> 'seuil', '')::numeric; v jsonb;
begin
  if p_base is null or p_base <= 0 or (v_seuil is not null and p_base < v_seuil) then
    return jsonb_build_object('total', 0, 'tranches', '[]'::jsonb);
  end if;
  case p_tax ->> 'calcul'
    when 'taux' then return jsonb_build_object('total', round(p_base * (p_tax ->> 'taux')::numeric / 100), 'tranches', '[]'::jsonb);
    when 'forfait' then return jsonb_build_object('total', (p_tax ->> 'montant')::bigint, 'tranches', '[]'::jsonb);
    else v := private.progressive(p_base, p_tax -> 'bareme'); return v;
  end case;
end $$;

-- ── Calcul d'une déclaration ─────────────────────────────────────────────────
create or replace function private.compute_declaration(p_params jsonb, p_ca bigint, p_charges bigint, p_salaries jsonb, p_exo jsonb, p_maj_pct numeric, p_credit bigint default 0)
returns jsonb language plpgsql immutable as $$
declare
  v_masse bigint; v_resultat bigint; v_is jsonb; v_cot jsonb := jsonb_build_object('total', 0, 'tranches', '[]'::jsonb);
  v_cot_base text := coalesce(p_params ->> 'baremeCotBase', 'individuel');
  s jsonb; v_one jsonb; v_sal_rows jsonb := '[]'::jsonb;
  v_impot_brut bigint; v_cot_brut bigint; v_impot bigint; v_cotis bigint;
  v_f numeric := 0; v_tis numeric := 0; v_tcot numeric; v_mis bigint := 0; v_mcot bigint := 0;
  v_maj bigint; v_exo_out jsonb := null;
  v_plaf_pct numeric := nullif(p_params ->> 'chargesPlafondPct', '')::numeric;
  v_justifie boolean := coalesce((p_params ->> '_justifie')::boolean, false);
  v_plafond bigint := null; v_ded bigint := p_charges;
  -- Autres impôts
  x jsonb; v_base numeric; v_res jsonb; v_brut bigint; v_exo_m bigint; v_rows jsonb; v_n int;
  v_autres jsonb := '[]'::jsonb; v_autres_brut bigint := 0; v_autres_exo bigint := 0; v_activite boolean;
begin
  if p_charges < 0 then
    raise exception 'Charges négatives interdites' using errcode = '22023';
  end if;
  select coalesce(sum((x2 ->> 'salaire')::bigint), 0) into v_masse from jsonb_array_elements(coalesce(p_salaries, '[]')) x2;
  if exists (select 1 from jsonb_array_elements(coalesce(p_salaries, '[]')) x2 where (x2 ->> 'salaire')::bigint < 0) then
    raise exception 'Salaire négatif interdit' using errcode = '22023';
  end if;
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
  end if;

  -- Autres impôts : une ligne par catégorie active.
  v_activite := p_ca <> 0 or p_charges > 0 or v_masse > 0;
  for x in select * from jsonb_array_elements(case when jsonb_typeof(p_params -> 'autresImpots') = 'array' then p_params -> 'autresImpots' else '[]'::jsonb end) loop
    continue when not coalesce((x ->> 'actif')::boolean, true);
    v_rows := '[]'::jsonb; v_n := null;
    if x ->> 'assiette' = 'salarie' then
      v_brut := 0; v_n := 0; v_base := v_masse;
      for s in select * from jsonb_array_elements(coalesce(p_salaries, '[]')) loop
        v_res := private.other_tax_amount(x, (s ->> 'salaire')::numeric);
        if (v_res ->> 'total')::bigint > 0 then v_n := v_n + 1; end if;
        v_brut := v_brut + (v_res ->> 'total')::bigint;
        v_rows := v_rows || jsonb_build_object('nom', s ->> 'nom', 'salaire', (s ->> 'salaire')::bigint, 'montant', (v_res ->> 'total')::bigint);
      end loop;
    else
      v_base := case x ->> 'assiette'
        when 'ca' then greatest(p_ca, 0)
        when 'benefice' then greatest(v_resultat, 0)
        when 'charges' then p_charges
        when 'masse' then v_masse
        else case when v_activite then 1 else 0 end end;
      v_res := private.other_tax_amount(x, v_base);
      v_brut := (v_res ->> 'total')::bigint;
      v_rows := v_res -> 'tranches';
      if x ->> 'assiette' = 'aucune' then v_base := null; end if;
    end if;
    v_exo_m := case when coalesce((x ->> 'exonerable')::boolean, false) and p_exo is not null then round(v_brut * v_tis / 100) else 0 end;
    v_autres_brut := v_autres_brut + v_brut;
    v_autres_exo := v_autres_exo + v_exo_m;
    v_autres := v_autres || jsonb_build_object('id', x ->> 'id', 'nom', x ->> 'nom', 'assiette', x ->> 'assiette', 'calcul', x ->> 'calcul',
      'taux', x -> 'taux', 'montantForfait', x -> 'montant', 'seuil', x -> 'seuil', 'base', v_base, 'brut', v_brut, 'exoneration', v_exo_m,
      'montant', v_brut - v_exo_m, 'tranches', case when x ->> 'assiette' = 'salarie' then '[]'::jsonb else coalesce(v_rows, '[]'::jsonb) end,
      'salaries', case when x ->> 'assiette' = 'salarie' then v_rows else '[]'::jsonb end, 'nbSalaries', v_n);
  end loop;

  if p_exo is not null then
    v_exo_out := jsonb_build_object('rang', (p_exo ->> 'rang')::int, 'sur', (p_exo ->> 'sur')::int,
      'fin', p_exo ->> 'fin', 'degressif', (p_exo ->> 'degressif')::boolean,
      'tauxIS', v_tis, 'tauxCot', v_tcot, 'impotBrut', v_impot_brut, 'cotisationsBrutes', v_cot_brut,
      'montantIS', v_mis, 'montantCot', v_mcot, 'montantAutres', v_autres_exo);
  end if;

  v_maj := round((v_impot + v_cotis + v_autres_brut - v_autres_exo) * coalesce(p_maj_pct, 0) / 100);
  return jsonb_build_object(
    'ca', p_ca, 'charges', p_charges, 'chargesDeductibles', v_ded, 'chargesNonDeductibles', p_charges - v_ded,
    'plafondCharges', v_plafond, 'justifie', v_justifie, 'masse', v_masse, 'resultat', v_resultat,
    'nbSalaries', jsonb_array_length(coalesce(p_salaries, '[]')),
    'impotBrut', v_impot_brut, 'cotisationsBrutes', v_cot_brut,
    'impot', v_impot, 'cotisations', v_cotis,
    'autresBruts', v_autres_brut, 'autres', v_autres_brut - v_autres_exo,
    'tauxIS', case when v_resultat > 0 then round(v_impot_brut::numeric * 100 / v_resultat, 2) else 0 end,
    'tauxCot', case when v_masse > 0 then round(v_cot_brut::numeric * 100 / v_masse, 2) else 0 end,
    'majPct', coalesce(p_maj_pct, 0), 'majoration', v_maj, 'credit', coalesce(p_credit, 0),
    'total', v_impot + v_cotis + v_autres_brut - v_autres_exo + v_maj - coalesce(p_credit, 0),
    'exoneration', v_exo_out,
    'detail', jsonb_build_object('is', v_is -> 'tranches', 'cot', v_cot -> 'tranches',
      'cotBase', v_cot_base, 'salaries', v_sal_rows,
      'chargesDeductibles', v_ded, 'chargesNonDeductibles', p_charges - v_ded,
      'plafondPct', v_plaf_pct, 'plafondCharges', v_plafond, 'justifie', v_justifie,
      'autres', v_autres));
end $$;

-- ── Ce que l'entreprise voit de ses règles ───────────────────────────────────
create or replace function public.company_tax_overview(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.tax_rule_versions := private.current_tax_rules(); v_period text; v_exo jsonb; v_due bigint;
begin
  if not private.can_read_company(p_company) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  v_period := private.period_add(private.period_of(now()), -1);
  v_exo := private.exemption_for(p_company, v_period, r.params, false);
  select coalesce(sum(amount), 0) into v_due from public.tax_assessments where company_id = p_company and status = 'a_payer';
  return jsonb_build_object(
    'period', v_period,
    'deadline', private.period_deadline(v_period, (r.params ->> 'delaiJours')::int),
    'declared', exists (select 1 from public.tax_declarations where company_id = p_company and period = v_period and status in ('submitted', 'validated'))
      or exists (select 1 from public.company_period_waivers where company_id = p_company and period = v_period and revoked_at is null),
    'waived', exists (select 1 from public.company_period_waivers where company_id = p_company and period = v_period and revoked_at is null),
    'exemption', v_exo,
    'rules', jsonb_build_object('version', r.version, 'baremeIS', r.params -> 'baremeIS', 'baremeCot', r.params -> 'baremeCot',
      'baremeCotBase', r.params ->> 'baremeCotBase', 'majoration', r.params -> 'majoration', 'delaiJours', r.params -> 'delaiJours',
      'delaiPaiementJours', r.params -> 'delaiPaiementJours',
      'autresImpots', coalesce((select jsonb_agg(x) from jsonb_array_elements(
        case when jsonb_typeof(r.params -> 'autresImpots') = 'array' then r.params -> 'autresImpots' else '[]'::jsonb end) x
        where coalesce((x ->> 'actif')::boolean, true)), '[]'::jsonb)),
    'amountDue', v_due,
    'activeEmployees', (select count(*) from public.company_employees where company_id = p_company and left_at is null),
    'weeklyPayroll', (select coalesce(sum(weekly_salary), 0) from public.company_employees where company_id = p_company and left_at is null));
end $$;

revoke all on function private.validate_bareme(text, jsonb), private.other_tax_amount(jsonb, numeric) from public, anon, authenticated;
