-- Catégories d'impôts personnalisées (règles fiscales « autresImpots »)
create temp table p86 as select '{"baremeIS":[{"taux":10,"jusqua":null,"libelle":""}],"baremeCot":[{"taux":0,"jusqua":null,"libelle":""}],
  "baremeCotBase":"individuel","majoration":10,"delaiJours":2,"exoIS":50,"exoCot":0,"exoPeriodes":3,"exoDegressif":false}'::jsonb as base;
create function tests.p86(p_autres jsonb) returns jsonb language sql as $$ select base || jsonb_build_object('autresImpots', p_autres) from p86 $$;
create function tests.c86(p_autres jsonb, p_ca bigint, p_charges bigint, p_sal jsonb, p_exo jsonb default null, p_maj numeric default 0) returns jsonb
  language sql as $$ select private.compute_declaration(tests.p86(p_autres), p_ca, p_charges, p_sal, p_exo, p_maj, 0) $$;

-- Sans catégorie : rien ne change
select tests.ok((tests.c86('[]', 100000, 20000, '[]') ->> 'autres')::bigint = 0, 'aucune catégorie : autres = 0');
select tests.ok((tests.c86('[]', 100000, 20000, '[]') ->> 'total')::bigint = 8000, 'aucune catégorie : total = impôt seul');
select tests.ok((private.compute_declaration((select base from p86), 100000, 20000, '[]', null, 0) ->> 'total')::bigint = 8000, 'paramètres sans la clé : inchangé');

-- Taux sur le chiffre d'affaires
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 20000, '[]') ->> 'autres')::bigint = 2000,
  'taux de 2 % du CA');
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 20000, '[]') ->> 'total')::bigint = 10000,
  'la catégorie s''ajoute au total');
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2}]', -5000, 0, '[]') ->> 'autres')::bigint = 0,
  'CA négatif : rien à payer');
-- Seuil
select tests.ok((tests.c86('[{"id":"lux","nom":"Taxe luxe","actif":true,"assiette":"ca","calcul":"taux","taux":5,"seuil":150000}]', 100000, 0, '[]') ->> 'autres')::bigint = 0,
  'sous le seuil : pas dû');
select tests.ok((tests.c86('[{"id":"lux","nom":"Taxe luxe","actif":true,"assiette":"ca","calcul":"taux","taux":5,"seuil":150000}]', 200000, 0, '[]') ->> 'autres')::bigint = 10000,
  'au-dessus du seuil : dû sur toute l''assiette');
-- Inactive
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":false,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 0, '[]') ->> 'autres')::bigint = 0,
  'catégorie désactivée ignorée');
select tests.ok(jsonb_array_length(tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":false,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 0, '[]') -> 'detail' -> 'autres') = 0,
  'catégorie désactivée absente du détail');
-- Forfait par salarié
select tests.ok((tests.c86('[{"id":"emb","nom":"Taxe d''embauche","actif":true,"assiette":"salarie","calcul":"forfait","montant":100}]', 100000, 0,
  '[{"nom":"A","salaire":5000},{"nom":"B","salaire":3000},{"nom":"C","salaire":0}]') ->> 'autres')::bigint = 200, 'forfait par salarié payé');
select tests.ok((tests.c86('[{"id":"emb","nom":"Taxe d''embauche","actif":true,"assiette":"salarie","calcul":"forfait","montant":100,"seuil":4000}]', 100000, 0,
  '[{"nom":"A","salaire":5000},{"nom":"B","salaire":3000}]') -> 'detail' -> 'autres' -> 0 ->> 'nbSalaries')::int = 1, 'seuil par salaire');
-- Barème sur le bénéfice
select tests.ok((tests.c86('[{"id":"sur","nom":"Surtaxe","actif":true,"assiette":"benefice","calcul":"bareme",
  "bareme":[{"taux":0,"jusqua":50000,"libelle":""},{"taux":10,"jusqua":null,"libelle":""}]}]', 100000, 20000, '[]') ->> 'autres')::bigint = 3000,
  'barème progressif sur le bénéfice');
select tests.ok(jsonb_array_length(tests.c86('[{"id":"sur","nom":"Surtaxe","actif":true,"assiette":"benefice","calcul":"bareme",
  "bareme":[{"taux":0,"jusqua":50000,"libelle":""},{"taux":10,"jusqua":null,"libelle":""}]}]', 100000, 20000, '[]') -> 'detail' -> 'autres' -> 0 -> 'tranches') = 2,
  'tranches exposées dans le détail');
-- Charges et masse salariale
select tests.ok((tests.c86('[{"id":"veh","nom":"Taxe véhicules","actif":true,"assiette":"charges","calcul":"taux","taux":3}]', 100000, 20000, '[]') ->> 'autres')::bigint = 600,
  'taux sur les charges');
select tests.ok((tests.c86('[{"id":"fp","nom":"Formation","actif":true,"assiette":"masse","calcul":"taux","taux":1}]', 100000, 0, '[{"nom":"A","salaire":10000}]') ->> 'autres')::bigint = 100,
  'taux sur la masse salariale');
-- Forfait sans assiette : dû seulement en cas d'activité
select tests.ok((tests.c86('[{"id":"lic","nom":"Licence","actif":true,"assiette":"aucune","calcul":"forfait","montant":500}]', 100000, 0, '[]') ->> 'autres')::bigint = 500,
  'forfait hebdomadaire dû en cas d''activité');
select tests.ok((tests.c86('[{"id":"lic","nom":"Licence","actif":true,"assiette":"aucune","calcul":"forfait","montant":500}]', 0, 0, '[]') ->> 'autres')::bigint = 0,
  'forfait non dû sans activité');
-- Plusieurs catégories cumulées
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2},
  {"id":"lic","nom":"Licence","actif":true,"assiette":"aucune","calcul":"forfait","montant":500}]', 100000, 0, '[]') ->> 'autres')::bigint = 2500, 'catégories cumulées');
-- Majoration de retard sur l'ensemble
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 20000, '[]', null, 10) ->> 'majoration')::bigint = 1000,
  'majoration appliquée aux autres impôts');
-- Exonération de démarrage
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2,"exonerable":true}]', 100000, 20000, '[]',
  '{"rang":1,"sur":3,"fin":"2026-S50","degressif":false,"exoIS":50,"exoCot":0}') ->> 'autres')::bigint = 1000, 'catégorie exonérable réduite');
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2,"exonerable":true}]', 100000, 20000, '[]',
  '{"rang":1,"sur":3,"fin":"2026-S50","degressif":false,"exoIS":50,"exoCot":0}') -> 'exoneration' ->> 'montantAutres')::bigint = 1000, 'montant exonéré exposé');
select tests.ok((tests.c86('[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2}]', 100000, 20000, '[]',
  '{"rang":1,"sur":3,"fin":"2026-S50","degressif":false,"exoIS":50,"exoCot":0}') ->> 'autres')::bigint = 2000, 'catégorie non exonérable payée en entier');

-- Paliers : la tranche atteinte s'applique à tout le montant
select tests.ok((tests.c86('[{"id":"pal","nom":"Taxe paliers","actif":true,"assiette":"ca","calcul":"paliers","paliersType":"taux",
  "bareme":[{"taux":1,"jusqua":50000,"libelle":""},{"taux":3,"jusqua":null,"libelle":""}]}]', 40000, 0, '[]') ->> 'autres')::bigint = 400, 'palier 1 : 1 % de tout');
select tests.ok((tests.c86('[{"id":"pal","nom":"Taxe paliers","actif":true,"assiette":"ca","calcul":"paliers","paliersType":"taux",
  "bareme":[{"taux":1,"jusqua":50000,"libelle":""},{"taux":3,"jusqua":null,"libelle":""}]}]', 100000, 0, '[]') ->> 'autres')::bigint = 3000, 'palier 2 : 3 % de tout (non progressif)');
select tests.ok((tests.c86('[{"id":"pal","nom":"Taxe paliers","actif":true,"assiette":"ca","calcul":"paliers","paliersType":"taux",
  "bareme":[{"taux":1,"jusqua":50000,"libelle":""},{"taux":3,"jusqua":null,"libelle":""}]}]', 50000, 0, '[]') ->> 'autres')::bigint = 500, 'limite incluse dans la tranche');
select tests.ok((tests.c86('[{"id":"pal","nom":"Taxe paliers","actif":true,"assiette":"ca","calcul":"paliers","paliersType":"taux",
  "bareme":[{"taux":1,"jusqua":50000,"libelle":""},{"taux":3,"jusqua":null,"libelle":""}]}]', 100000, 0, '[]') -> 'detail' -> 'autres' -> 0 -> 'tranches' -> 0 ->> 'de')::numeric = 50000,
  'palier appliqué exposé');
select tests.ok((tests.c86('[{"id":"lic","nom":"Licence","actif":true,"assiette":"ca","calcul":"paliers","paliersType":"montant",
  "bareme":[{"taux":0,"montant":200,"jusqua":100000,"libelle":"Petite"},{"taux":0,"montant":1000,"jusqua":null,"libelle":"Grande"}]}]', 250000, 0, '[]') ->> 'autres')::bigint = 1000,
  'palier en montant fixe');
select tests.ok((tests.c86('[{"id":"lic","nom":"Licence","actif":true,"assiette":"salarie","calcul":"paliers","paliersType":"montant",
  "bareme":[{"taux":0,"montant":10,"jusqua":5000,"libelle":""},{"taux":0,"montant":50,"jusqua":null,"libelle":""}]}]', 100000, 0,
  '[{"nom":"A","salaire":3000},{"nom":"B","salaire":8000}]') ->> 'autres')::bigint = 60, 'paliers par salarié');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"paliers","bareme":[{"taux":1,"jusqua":null}]}]'))$$,
  'type de paliers obligatoire', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"paliers","paliersType":"montant","bareme":[{"taux":0,"jusqua":null}]}]'))$$,
  'montant de palier obligatoire', '22023');

-- Validation
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"taux","taux":2},{"id":"a","nom":"Taxe B","assiette":"ca","calcul":"taux","taux":2}]'))$$,
  'identifiant en double refusé', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"aucune","calcul":"taux","taux":2}]'))$$,
  'sans assiette : forfait obligatoire', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"taux","taux":150}]'))$$,
  'taux hors bornes refusé', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"","assiette":"ca","calcul":"taux","taux":2}]'))$$,
  'nom obligatoire', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ventes","calcul":"taux","taux":2}]'))$$,
  'assiette inconnue refusée', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"forfait","montant":-5}]'))$$,
  'forfait négatif refusé', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"a","nom":"Taxe A","assiette":"ca","calcul":"bareme","bareme":[{"taux":5,"jusqua":100}]}]'))$$,
  'barème mal formé refusé', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('[{"id":"A B","nom":"Taxe A","assiette":"ca","calcul":"taux","taux":2}]'))$$,
  'identifiant invalide refusé', '22023');
select tests.throws($$select private.validate_tax_params(tests.p86('{"id":"a"}'))$$, 'liste attendue', '22023');
select private.validate_tax_params(tests.p86('[{"id":"tca","nom":"Taxe sur le CA","assiette":"ca","calcul":"taux","taux":2,"seuil":1000,"exonerable":true,"description":"Pour tous"}]'));
select tests.ok(true, 'catégorie valide acceptée');
-- Les barèmes de base gardent leur validation
select tests.throws($$select private.validate_tax_params((select base || '{"baremeIS":[{"taux":10,"jusqua":100}]}' from p86))$$, 'barème IS toujours validé', '22023');

-- Publication et vue entreprise
delete from public.tax_rule_versions;
insert into public.tax_rule_versions(version, params, reason, source) select 1, base || '{"debutSuivi":"2026-S42"}', 'test', 'import' from p86;
create temp table u86 as select tests.create_user('Fisc', '100000000000000086') as fisc, tests.create_user('Patron', '500000000000000086') as boss;
grant select on u86 to authenticated;
select tests.approve((select fisc from u86), array['finance.rules', 'companies.manage']);
create temp table k86(c uuid); grant all on k86 to authenticated;
select tests.login((select fisc from u86));
select public.tax_rules_publish('{"autresImpots":[{"id":"tca","nom":"Taxe sur le CA","actif":true,"assiette":"ca","calcul":"taux","taux":2},
  {"id":"old","nom":"Ancienne taxe","actif":false,"assiette":"ca","calcul":"taux","taux":1}]}', 'Nouvelle taxe');
select tests.ok(jsonb_array_length((select params from private.current_tax_rules()) -> 'autresImpots') = 2, 'catégories publiées');
select tests.throws($$select public.tax_rules_publish('{"autresImpots":[{"id":"x","nom":"Taxe X","assiette":"aucune","calcul":"taux","taux":1}]}', 'Mauvaise')$$,
  'publication invalide refusée', '22023');
insert into k86 select public.company_create('Taxée', null, '500000000000000086', 'Patron', 'aucune', '2026-S40', 't');
select tests.ok(jsonb_array_length(public.company_tax_overview((select c from k86)) -> 'rules' -> 'autresImpots') = 1,
  'l''entreprise voit seulement les catégories actives');
select tests.ok((public.tax_rules_simulate((select params from private.current_tax_rules()), 100000, 0, '[]') ->> 'autres')::bigint = 2000,
  'le simulateur inclut les autres impôts');
select tests.logout();
