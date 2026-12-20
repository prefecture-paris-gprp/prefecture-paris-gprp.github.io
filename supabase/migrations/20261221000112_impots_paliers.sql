-- Catégories d'impôts : mode « paliers » (tranches non progressives).
-- La tranche dans laquelle tombe l'assiette s'applique à tout le montant :
--   paliersType = 'taux'    → pourcentage de cette tranche × assiette entière
--   paliersType = 'montant' → montant fixe de cette tranche
-- (le mode « bareme » reste progressif : chaque taux sur la part de sa tranche).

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
      if coalesce(x ->> 'calcul', '') not in ('taux', 'bareme', 'paliers', 'forfait') then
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
      if x ->> 'calcul' in ('bareme', 'paliers') then
        perform private.validate_bareme(v_nom, x -> 'bareme');
      end if;
      if x ->> 'calcul' = 'paliers' then
        if coalesce(x ->> 'paliersType', '') not in ('taux', 'montant') then
          raise exception 'Impôt « % » : paliers en pourcentage ou en montant fixe', v_nom using errcode = '22023';
        end if;
        if x ->> 'paliersType' = 'montant' and exists (select 1 from jsonb_array_elements(x -> 'bareme') t
            where nullif(t ->> 'montant', '') is null or (t ->> 'montant')::numeric < 0 or (t ->> 'montant')::numeric <> floor((t ->> 'montant')::numeric)) then
          raise exception 'Impôt « % » : chaque palier doit avoir un montant entier positif', v_nom using errcode = '22023';
        end if;
      end if;
      if nullif(x ->> 'seuil', '') is not null and ((x ->> 'seuil')::numeric < 0 or (x ->> 'seuil')::numeric <> floor((x ->> 'seuil')::numeric)) then
        raise exception 'Impôt « % » : seuil entier positif attendu', v_nom using errcode = '22023';
      end if;
    end loop;
  end if;
end $$;

create or replace function private.other_tax_amount(p_tax jsonb, p_base numeric) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare v_seuil numeric := nullif(p_tax ->> 'seuil', '')::numeric; v jsonb; t jsonb; v_de numeric := 0; v_m bigint;
begin
  if p_base is null or p_base <= 0 or (v_seuil is not null and p_base < v_seuil) then
    return jsonb_build_object('total', 0, 'tranches', '[]'::jsonb);
  end if;
  case p_tax ->> 'calcul'
    when 'taux' then return jsonb_build_object('total', round(p_base * (p_tax ->> 'taux')::numeric / 100), 'tranches', '[]'::jsonb);
    when 'forfait' then return jsonb_build_object('total', (p_tax ->> 'montant')::bigint, 'tranches', '[]'::jsonb);
    when 'paliers' then
      -- La tranche atteinte s'applique à TOUT le montant (pas de calcul progressif).
      for t in select * from jsonb_array_elements(p_tax -> 'bareme') loop
        if nullif(t ->> 'jusqua', '') is null or p_base <= (t ->> 'jusqua')::numeric then
          v_m := case when p_tax ->> 'paliersType' = 'montant' then (t ->> 'montant')::bigint
            else round(p_base * (t ->> 'taux')::numeric / 100) end;
          return jsonb_build_object('total', v_m, 'tranches', jsonb_build_array(jsonb_build_object(
            'de', v_de, 'a', nullif(t ->> 'jusqua', '')::numeric, 'base', p_base,
            'taux', case when p_tax ->> 'paliersType' = 'montant' then null else (t ->> 'taux')::numeric end,
            'libelle', coalesce(t ->> 'libelle', ''), 'montant', v_m, 'palier', true)));
        end if;
        v_de := (t ->> 'jusqua')::numeric;
      end loop;
      return jsonb_build_object('total', 0, 'tranches', '[]'::jsonb);
    else v := private.progressive(p_base, p_tax -> 'bareme'); return v;
  end case;
end $$;
