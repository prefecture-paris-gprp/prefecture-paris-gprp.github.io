-- Plafond des charges déductibles et justificatifs de charges
create function tests.decl80(p uuid) returns public.tax_declarations language sql security definer set search_path = '' as $$ select * from public.tax_declarations where id = p $$;
create function tests.alerts80(p uuid) returns setof text language sql security definer set search_path = '' as $$ select code from public.declaration_alerts where declaration_id = p $$;
grant execute on function tests.decl80(uuid), tests.alerts80(uuid) to authenticated;
create temp table u as select tests.create_user('Admin', '100000000000000080') as admin, tests.create_user('Patron', '500000000000000080') as boss,
  tests.create_user('Autre', '500000000000000081') as other;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage', 'finance.declarations', 'finance.read', 'finance.rules']);
create temp table k(c uuid, c2 uuid, p text, d1 uuid, d2 uuid, d3 uuid, f text, f2 text); grant all on k to authenticated;

-- Validation des nouveaux paramètres
select tests.throws($$select private.validate_tax_params((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 0}')$$, 'plafond nul refusé', '22023');
select tests.throws($$select private.validate_tax_params((select params from private.current_tax_rules()) || '{"justifSeuil": -5}')$$, 'seuil négatif refusé', '22023');
select private.validate_tax_params((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 60, "justifSeuil": 100000}');
select tests.ok(true, 'paramètres valides acceptés');

-- Calcul : sans plafond, inchangé ; avec plafond, surplus non déductible ; levé si justifié
select tests.ok((private.compute_declaration((select params from private.current_tax_rules()), 1000000, 700000, '[]', null, 0) ->> 'resultat')::bigint = 300000, 'sans plafond : résultat = CA − charges');
select tests.ok((private.compute_declaration((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 60}', 1000000, 700000, '[]', null, 0) ->> 'resultat')::bigint = 400000, 'plafond 60 % : 100 000 non déductibles');
select tests.ok((private.compute_declaration((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 60}', 1000000, 700000, '[]', null, 0) ->> 'chargesNonDeductibles')::bigint = 100000, 'montant non déductible exposé');
select tests.ok((private.compute_declaration((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 60, "_justifie": true}', 1000000, 700000, '[]', null, 0) ->> 'resultat')::bigint = 300000, 'justifié : plafond levé');
select tests.ok((private.compute_declaration((select params from private.current_tax_rules()) || '{"chargesPlafondPct": 60}', -5000, 700000, '[]', null, 0) ->> 'chargesDeductibles')::bigint = 0, 'CA négatif : aucune charge déductible au-delà');

insert into public.tax_rule_versions(version, params, reason)
select version + 1, params || '{"chargesPlafondPct": 60, "justifSeuil": 100000}', 'Test plafond' from private.current_tax_rules();

select tests.login((select admin from u));
insert into k(c, c2, p) select public.company_create('Vignoble Test', 'Vigneron', '500000000000000080', 'Jean VIN', 'aucune', null, 't'),
  public.company_create('Autre Test', 'Garage', '500000000000000081', 'Marc AUT', 'aucune', null, 't'), private.period_of(now());
select tests.logout();

-- Dépôt des fichiers : seulement dans le dossier de son entreprise
select tests.login((select boss from u));
update k set f = (select c from k) || '/' || gen_random_uuid() || '.pdf', f2 = (select c2 from k) || '/' || gen_random_uuid() || '.pdf';
insert into storage.objects(bucket_id, name, metadata) select 'justificatifs', f, '{"size": 1234}' from k;
select tests.throws($$insert into storage.objects(bucket_id, name) select 'justificatifs', f2 from k$$, 'dossier d''une autre entreprise refusé');
select tests.throws($$insert into storage.objects(bucket_id, name) select 'justificatifs', (select c from k) || '/x.exe'$$, 'chemin invalide refusé');

-- Aperçu : plafond appliqué, puis levé si justifié
select tests.ok((public.declaration_preview((select c from k), private.period_add((select p from k), -1), 1000000, 700000, '[]') ->> 'resultat')::bigint = 400000, 'aperçu plafonné');
select tests.ok((public.declaration_preview((select c from k), private.period_add((select p from k), -1), 1000000, 700000, '[]', true) ->> 'resultat')::bigint = 300000, 'aperçu justifié');

-- Dépôt sans justificatif (ancienne signature) : plafond + alerte
update k set d1 = public.declaration_submit((select c from k), private.period_add((select p from k), -3), 1000000, 700000, '[]', 'Jean VIN', null, false, null, null);
select tests.ok((select resultat = 400000 and (detail ->> 'chargesNonDeductibles')::bigint = 100000 and justificatifs = '[]' from tests.decl80((select d1 from k))), 'déclaration plafonnée, détail conservé');
select tests.ok('charges_non_justifiees' in (select tests.alerts80((select d1 from k))), 'alerte charges non justifiées');

-- Justificatif d'une autre entreprise ou inexistant : refus
select tests.throws($$select public.declaration_submit((select c from k), private.period_add((select p from k), -2), 1000000, 700000, '[]', 'Jean VIN', null, false, null, null, jsonb_build_array(jsonb_build_object('path', (select f2 from k), 'name', 'x.pdf')))$$, 'fichier d''une autre entreprise refusé', '22023');
select tests.throws($$select public.declaration_submit((select c from k), private.period_add((select p from k), -2), 1000000, 700000, '[]', 'Jean VIN', null, false, null, null, jsonb_build_array(jsonb_build_object('path', (select c from k) || '/' || gen_random_uuid() || '.pdf')))$$, 'fichier absent refusé', '22023');

-- Dépôt avec justificatif : plafond levé, pas d'alerte
update k set d2 = public.declaration_submit((select c from k), private.period_add((select p from k), -2), 1000000, 700000, '[]', 'Jean VIN', null, false, null, null,
  jsonb_build_array(jsonb_build_object('path', (select f from k), 'name', 'Facture camion.pdf')));
select tests.ok((select resultat = 300000 and justificatifs -> 0 ->> 'name' = 'Facture camion.pdf' and (justificatifs -> 0 ->> 'size')::int = 1234 from tests.decl80((select d2 from k))), 'justificatif enregistré, plafond levé');
select tests.ok(not ('charges_non_justifiees' in (select tests.alerts80((select d2 from k)))), 'aucune alerte avec justificatif');

-- Petites charges sous le seuil : pas d'alerte
update k set d3 = public.declaration_submit((select c from k), private.period_add((select p from k), -1), 1000000, 50000, '[]', 'Jean VIN', null, false, null, null);
select tests.ok(not ('charges_non_justifiees' in (select tests.alerts80((select d3 from k)))), 'sous le seuil : pas d''alerte');
select tests.ok((select count(*) from storage.objects where bucket_id = 'justificatifs') = 1, 'l''entreprise voit son justificatif');
select tests.logout();

-- Lecture : finances oui, autre entreprise non
select tests.login((select admin from u));
select tests.ok((select count(*) from storage.objects where bucket_id = 'justificatifs') = 1, 'les finances voient le justificatif');
select tests.logout();
select tests.login((select other from u));
select tests.ok((select count(*) from storage.objects where bucket_id = 'justificatifs') = 0, 'une autre entreprise ne voit rien');
select tests.logout();
