-- =============================================================================
-- 0119 — OAD (opérations anti-délinquance) dans les opérations ORSEC / NOVI :
-- modèles prêts à l'emploi (contrôle de flux, péages, contrôles routiers,
-- transports, sécurisation de quartier, établissements de nuit, rodéos) et
-- résultats propres aux contrôles (véhicules et personnes contrôlés,
-- dépistages, permis retenus, immobilisations, refus d'obtempérer,
-- personnes recherchées découvertes…).
-- =============================================================================

create or replace function private.op_kinds() returns text[] language sql immutable as $$
  select array['interpellation', 'garde_a_vue', 'controle_identite', 'controle_vehicule', 'controle_commerce', 'perquisition',
    'saisie_stupefiants', 'saisie_armes', 'saisie_numeraire', 'saisie_vehicule', 'saisie_autre', 'verbalisation', 'fermeture_administrative',
    'controle_fiscal', 'redressement', 'autre',
    'personne_controlee', 'personne_recherchee', 'depistage', 'depistage_positif', 'retention_permis', 'immobilisation_vehicule',
    'mise_fourriere', 'refus_obtemperer', 'delit_routier', 'marchandise_saisie']
$$;

alter table public.crise_op_faits drop constraint crise_op_faits_kind_check;
alter table public.crise_op_faits add constraint crise_op_faits_kind_check check (kind = any(private.op_kinds()));

create or replace function private.op_kind_label(p text) returns text language sql immutable as $$
  select case p
    when 'interpellation' then 'Interpellation' when 'garde_a_vue' then 'Garde à vue' when 'controle_identite' then 'Contrôle d''identité'
    when 'controle_vehicule' then 'Véhicules contrôlés' when 'controle_commerce' then 'Contrôle de commerce' when 'perquisition' then 'Perquisition'
    when 'saisie_stupefiants' then 'Saisie de stupéfiants' when 'saisie_armes' then 'Saisie d''armes' when 'saisie_numeraire' then 'Saisie de numéraire'
    when 'saisie_vehicule' then 'Saisie de véhicule' when 'saisie_autre' then 'Autre saisie' when 'verbalisation' then 'Verbalisation'
    when 'fermeture_administrative' then 'Fermeture administrative' when 'controle_fiscal' then 'Contrôle fiscal' when 'redressement' then 'Redressement / avoirs saisis'
    when 'personne_controlee' then 'Personnes contrôlées' when 'personne_recherchee' then 'Personne recherchée découverte'
    when 'depistage' then 'Dépistage (alcool / stupéfiants)' when 'depistage_positif' then 'Dépistage positif' when 'retention_permis' then 'Rétention de permis'
    when 'immobilisation_vehicule' then 'Immobilisation de véhicule' when 'mise_fourriere' then 'Mise en fourrière' when 'refus_obtemperer' then 'Refus d''obtempérer'
    when 'delit_routier' then 'Délit routier' when 'marchandise_saisie' then 'Marchandises saisies'
    else 'Autre' end
$$;

create or replace function public.crise_op_fait_add(p_dispositif uuid, p_account uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_kind text := lower(coalesce(p ->> 'kind', '')); v_q numeric; v_cible uuid; v_at timestamptz; v_new public.crise_op_faits;
begin
  perform private.op_lock(p_dispositif, p_account, true);
  if not (v_kind = any(private.op_kinds())) then raise exception 'Type de résultat inconnu' using errcode = '22023'; end if;
  begin v_q := coalesce(nullif(p ->> 'quantity', '')::numeric, 1); exception when others then raise exception 'Quantité invalide' using errcode = '22023'; end;
  if v_q <= 0 or v_q > 1000000000 then raise exception 'Quantité invalide' using errcode = '22023'; end if;
  begin v_cible := nullif(p ->> 'cible_id', '')::uuid; v_at := coalesce(nullif(p ->> 'at', '')::timestamptz, now());
  exception when others then raise exception 'Cible ou heure invalide' using errcode = '22023'; end;
  if v_at > now() + interval '5 minutes' then raise exception 'Heure dans le futur' using errcode = '22023'; end if;
  if v_cible is not null and not exists (select 1 from public.crise_op_cibles where id = v_cible and dispositif_id = p_dispositif and removed_at is null) then
    raise exception 'Cible introuvable' using errcode = '22023'; end if;
  if v_kind in ('autre', 'saisie_autre') and private.crise_txt(p, 'note', 2000) is null then raise exception 'Précisez la nature' using errcode = '22023'; end if;
  insert into public.crise_op_faits(dispositif_id, account_id, cible_id, kind, quantity, location, note, at, created_by_name)
  values (p_dispositif, p_account, v_cible, v_kind, round(v_q, 2), private.crise_txt(p, 'location', 200), private.crise_txt(p, 'note', 2000), v_at, private.actor_name())
  returning * into v_new;
  perform private.crise_log(p_dispositif, p_account, 'op_resultat', private.op_kind_label(v_kind) || ' × ' || trim(to_char(v_new.quantity, 'FM999999999990.##'))
    || coalesce(' — ' || v_new.note, ''), to_jsonb(v_new));
  return v_new.id;
end $$;

-- -----------------------------------------------------------------------------
-- Modèles OAD
-- -----------------------------------------------------------------------------
insert into public.crise_modeles(code, name, category, subcategory, famille, type, description, objective, nature, gravity, priority, trigger_conditions,
  closure_conditions, consignes, services, missions, specific, builtin, updated_by_name)
select x ->> 'code', x ->> 'name', 'securite_publique', 'Opération anti-délinquance (OAD)', 'ordre_public', 'OPERATION', x ->> 'description', x ->> 'objective',
  x ->> 'nature', coalesce(x ->> 'gravity', 'moderee'), coalesce(x ->> 'priority', 'normale'), x ->> 'trigger_conditions', x ->> 'closure_conditions', x ->> 'consignes',
  (private.crise_modele_check(x)) -> 'services', (private.crise_modele_check(x)) -> 'missions', '{}'::jsonb, true, 'Préfecture de police'
from jsonb_array_elements($seed$[
{"code": "OAD-FLUX", "name": "OAD — Contrôle de flux",
 "description": "Contrôles des flux de véhicules et de personnes sur les axes d’entrée et de sortie d’un secteur (ponts, portes, grands axes).",
 "objective": "Intercepter les personnes et véhicules recherchés, les trafics et les armes en circulation.",
 "nature": "Opération anti-délinquance — contrôle de flux", "trigger_conditions": "Décision de la Préfecture sur un secteur et un créneau définis.",
 "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Points de contrôle filtrants annoncés par signalisation.\nCiblage sur les profils et véhicules signalés ; vérification systématique des fichiers.\nPas de poursuite en cas de refus d’obtempérer : relever et transmettre.\nSaisir chaque résultat en direct dans l’onglet Opération.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": "Tenue des points de contrôle."},
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": false, "instructions": "Points de contrôle en zone gendarmerie."},
  {"key": "routes", "label": "Gestionnaire des routes (DIRIF)", "match": ["dirif", "route"], "required": false, "instructions": "Balisage, neutralisation de voies et information trafic."}],
 "missions": [
  {"title": "Mise en place des points de contrôle", "description": "Installer et baliser les points filtrants.", "service": "police", "priority": "haute", "responsible": "", "due_minutes": 20},
  {"title": "Balisage et neutralisation de voies", "description": "Sécuriser les points de contrôle sur la chaussée.", "service": "routes", "priority": "haute", "responsible": "", "due_minutes": 20},
  {"title": "Contrôle des véhicules et des personnes", "description": "Contrôles ciblés, vérification des fichiers.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null}]},
{"code": "OAD-PEAGE", "name": "OAD — Contrôle aux péages",
 "description": "Contrôles des véhicules aux barrières de péage autoroutières, à l’entrée ou à la sortie de l’agglomération.",
 "objective": "Intercepter les go-fast, véhicules volés, armes, stupéfiants et personnes recherchées.",
 "nature": "Opération anti-délinquance — péages", "priority": "haute", "trigger_conditions": "Renseignement sur un transport illicite ou opération programmée.",
 "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Coordination avec l’exploitant pour fermer ou dédier des voies de péage.\nDispositif d’interception en aval en cas de forçage de la barrière.\nFouille des véhicules sur zone sécurisée hors voies de circulation.",
 "services": [
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": true, "instructions": "Contrôles à la barrière et interception."},
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": false, "instructions": "Renfort des contrôles."},
  {"key": "routes", "label": "Gestionnaire des routes (DIRIF)", "match": ["dirif", "route"], "required": true, "instructions": "Liaison avec l’exploitant, voies dédiées, information trafic."},
  {"key": "gign", "label": "GIGN", "match": ["gign"], "required": false, "instructions": "Interception de véhicules à risque."}],
 "missions": [
  {"title": "Voies de péage dédiées", "description": "Obtenir la fermeture ou l’affectation des voies.", "service": "routes", "priority": "haute", "responsible": "", "due_minutes": 30},
  {"title": "Contrôles à la barrière", "description": "Contrôles ciblés et fouilles sur zone sécurisée.", "service": "gendarmerie", "priority": "haute", "responsible": "", "due_minutes": 30},
  {"title": "Dispositif d’interception en aval", "description": "Intercepter les véhicules qui forcent le péage.", "service": "gendarmerie", "priority": "critique", "responsible": "", "due_minutes": 30}]},
{"code": "OAD-ROUTIER", "name": "OAD — Contrôles routiers (alcool, stupéfiants, vitesse)",
 "description": "Contrôles routiers de grande ampleur : dépistages d’alcool et de stupéfiants, vitesse, documents du véhicule.",
 "objective": "Réduire l’insécurité routière et détecter les délits routiers.", "nature": "Opération anti-délinquance — sécurité routière",
 "trigger_conditions": "Opération programmée (week-end, soirée, événement).", "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Dépistage systématique des conducteurs contrôlés.\nRétention immédiate du permis en cas de dépistage positif confirmé.\nImmobilisation ou fourrière des véhicules non assurés.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": ""},
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": false, "instructions": ""},
  {"key": "routes", "label": "Gestionnaire des routes (DIRIF)", "match": ["dirif", "route"], "required": false, "instructions": "Balisage des zones de contrôle."}],
 "missions": [
  {"title": "Zones de contrôle", "description": "Installer et baliser les zones de contrôle.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": 20},
  {"title": "Dépistages", "description": "Alcool et stupéfiants sur chaque conducteur contrôlé.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null}]},
{"code": "OAD-TRANSPORTS", "name": "OAD — Sécurisation des transports et des gares",
 "description": "Présence et contrôles dans les gares, stations et lignes de transport en commun.",
 "objective": "Lutter contre les vols, agressions, ventes à la sauvette et trafics dans les transports.", "nature": "Opération anti-délinquance — transports",
 "trigger_conditions": "Hausse des faits constatés ou opération programmée.", "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Patrouilles visibles aux heures de pointe.\nContrôles ciblés aux accès des stations.\nRelevé des faits pour le suivi statistique.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": ""},
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": false, "instructions": ""}],
 "missions": [
  {"title": "Patrouilles en gares et stations", "description": "Présence dissuasive et interventions.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": 15},
  {"title": "Contrôles aux accès", "description": "Contrôles ciblés aux entrées des stations.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null}]},
{"code": "OAD-QUARTIER", "name": "OAD — Sécurisation de quartier",
 "description": "Occupation visible et contrôles dans un quartier touché par la délinquance (regroupements, dégradations, nuisances).",
 "objective": "Rétablir la tranquillité publique et dissuader les regroupements délictueux.", "nature": "Opération anti-délinquance — quartier",
 "trigger_conditions": "Plaintes des habitants, faits récents, demande du maire.", "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Patrouilles pédestres et motorisées.\nContrôles des regroupements et des halls.\nVerbalisation des nuisances et des stationnements gênants.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": ""},
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": false, "instructions": ""}],
 "missions": [
  {"title": "Occupation du terrain", "description": "Patrouilles visibles dans le quartier.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": 15},
  {"title": "Contrôle des regroupements", "description": "Halls, parkings, points de regroupement.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null}]},
{"code": "OAD-NUIT", "name": "OAD — Établissements de nuit",
 "description": "Contrôles des bars, discothèques et commerces de nuit et de leurs abords.",
 "objective": "Faire respecter les règles d’exploitation, lutter contre les violences, les stupéfiants et le travail dissimulé.", "nature": "Opération anti-délinquance — vie nocturne",
 "trigger_conditions": "Signalements, rixes, nuisances répétées.", "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Contrôle des autorisations, des horaires et du personnel de sécurité.\nLa Préfecture décide des fermetures administratives au vu des constatations.\nDépistages en sortie d’établissement.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": ""},
  {"key": "justice", "label": "Tribunal / parquet", "match": ["tribunal", "justice", "parquet"], "required": false, "instructions": "Suites judiciaires."}],
 "missions": [
  {"title": "Contrôle des établissements", "description": "Autorisations, horaires, sécurité, personnel.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null},
  {"title": "Sécurisation des abords", "description": "Prévenir les rixes à la fermeture.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null}]},
{"code": "OAD-RODEOS", "name": "OAD — Lutte contre les rodéos urbains",
 "description": "Repérage et saisie des véhicules utilisés pour les rodéos, sans poursuite dangereuse.",
 "objective": "Faire cesser les rodéos, identifier les auteurs et saisir les engins.", "nature": "Opération anti-délinquance — rodéos",
 "trigger_conditions": "Rodéos signalés de façon répétée sur un secteur.", "closure_conditions": "Fin du créneau prévu, bilan transmis.",
 "consignes": "Aucune poursuite : identification par observation et vidéo.\nRecherche des engins dans les garages et caves sur réquisition.\nMise en fourrière systématique des engins saisis.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": ""},
  {"key": "justice", "label": "Tribunal / parquet", "match": ["tribunal", "justice", "parquet"], "required": false, "instructions": "Réquisitions et confiscations."}],
 "missions": [
  {"title": "Observation et identification", "description": "Repérer les auteurs et les lieux de stockage.", "service": "police", "priority": "normale", "responsible": "", "due_minutes": null},
  {"title": "Saisie des engins", "description": "Saisie et mise en fourrière.", "service": "police", "priority": "haute", "responsible": "", "due_minutes": null}]}
]$seed$::jsonb) x
on conflict (code) do nothing;

-- Le modèle « place nette » est rangé avec les autres opérations.
update public.crise_modeles set subcategory = 'Lutte contre les trafics (place nette)' where code = 'SP-PLACE-NETTE' and subcategory = 'Lutte contre les trafics';
