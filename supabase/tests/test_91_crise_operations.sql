-- Opérations (troisième type de dispositif) : cibles, résultats en direct, bilan, modèle « place nette »
create temp table u91 as select
  tests.create_user('Préfet', '100000000000000491') as prefet,
  tests.create_user('Chef police', '600000000000000491') as chefpn,
  tests.create_user('Agent police', '600000000000000492') as agentpn,
  tests.create_user('Chef SAMU', '700000000000000491') as chefsamu;
grant select on u91 to authenticated;
select tests.approve((select prefet from u91), array['crise.read', 'crise.manage', 'budget.manage']);
create temp table k91(pn uuid, samu uuid, d uuid, orsec uuid, c1 uuid, c2 uuid, f1 uuid, f2 uuid); grant all on k91 to authenticated;

select tests.login((select prefet from u91));
insert into k91(pn, samu) select public.budget_account_save(null, 'Police opé', null, true, 1), public.budget_account_save(null, 'SAMU opé', null, true, 2);
select public.budget_member_add((select pn from k91), '600000000000000491', 'Chef PN', 'responsable');
select public.budget_member_add((select pn from k91), '600000000000000492', 'Agent PN', 'membre');
select public.budget_member_add((select samu from k91), '700000000000000491', 'Chef SAMU', 'responsable');
select tests.ok(exists (select 1 from public.crise_modeles where code = 'SP-PLACE-NETTE' and type = 'OPERATION' and jsonb_array_length(missions) >= 4), 'modèle « place nette » fourni dans le type Opération');
update k91 set d = public.crise_dispositif_save(null, '{"name":"Place nette Cité des Fleurs","type":"operation","zone":"Cité des Fleurs"}'),
  orsec = public.crise_dispositif_save(null, '{"name":"Crue","type":"ORSEC"}');
select tests.ok((select type = 'OPERATION' and ref like 'OP-%' from public.crise_dispositifs where id = (select d from k91)), 'opération créée (référence OP-…)');
select tests.ok(private.crise_label('OPERATION', 'X') = 'Opération « X »', 'libellé « Opération »');
select public.crise_services_set((select d from k91), array[(select pn from k91)]);
update k91 set c1 = public.crise_op_cible_save(null, (select d from k91), jsonb_build_object('kind', 'lieu', 'label', 'Hall du bâtiment B', 'address', '12 rue des Lilas', 'account_id', (select pn from k91))),
  c2 = public.crise_op_cible_save(null, (select d from k91), '{"kind":"commerce","label":"Épicerie de nuit","notes":"Blanchiment suspecté"}');
select tests.throws($$select public.crise_op_cible_save(null, (select d from k91), jsonb_build_object('kind', 'lieu', 'label', 'X', 'account_id', (select samu from k91)))$$, 'service non engagé refusé', '22023');
select tests.throws($$select public.crise_op_cible_save(null, (select orsec from k91), '{"kind":"lieu","label":"Hall"}')$$, 'cibles réservées aux opérations', '22023');
select tests.throws($$select public.crise_op_fait_add((select d from k91), null, '{"kind":"interpellation"}')$$, 'pas de résultat avant le déclenchement', '55000');
select public.crise_activate((select d from k91));
update k91 set f1 = public.crise_op_fait_add((select d from k91), null, jsonb_build_object('kind', 'fermeture_administrative', 'cible_id', (select c2 from k91), 'note', '15 jours'));
select tests.logout();

select tests.login((select agentpn from u91));
select tests.ok((select count(*) from public.crise_op_cibles where dispositif_id = (select d from k91)) = 2, 'les agents du service engagé voient les cibles');
update k91 set f2 = public.crise_op_fait_add((select d from k91), (select pn from k91), jsonb_build_object('kind', 'saisie_stupefiants', 'quantity', '1250.5', 'cible_id', (select c1 from k91), 'location', 'Hall B'));
select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"interpellation","quantity":3}');
select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"interpellation","quantity":2}');
select tests.throws($$select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"saisie_autre"}')$$, 'autre saisie : nature obligatoire', '22023');
select tests.throws($$select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"interpellation","quantity":0}')$$, 'quantité positive', '22023');
select tests.throws($$select public.crise_op_fait_add((select d from k91), null, '{"kind":"interpellation"}')$$, 'un agent ne saisit pas au nom de la Préfecture', '42501');
select public.crise_op_cible_status((select c1 from k91), (select pn from k91), 'traitee', 'Point de deal démantelé');
select tests.throws($$select public.crise_op_cible_save((select c1 from k91), null, '{"kind":"lieu","label":"Autre"}')$$, 'un service ne modifie pas les cibles', '42501');
select tests.throws($$select public.crise_op_fait_cancel((select f1 from k91), 'erreur')$$, 'un service n''annule pas un résultat de la Préfecture', '42501');
select public.crise_op_fait_cancel((select f2 from k91), 'Pesée refaite');
select tests.ok(((public.crise_op_bilan((select d from k91))) -> 'totaux' ->> 'interpellation')::numeric = 5
  and (public.crise_op_bilan((select d from k91))) -> 'totaux' ->> 'saisie_stupefiants' is null
  and ((public.crise_op_bilan((select d from k91))) -> 'totaux' ->> 'fermeture_administrative')::numeric = 1, 'bilan : totaux (annulation exclue)');
select tests.ok(jsonb_array_length((public.crise_op_bilan((select d from k91))) -> 'services') = 2
  and ((public.crise_op_bilan((select d from k91))) -> 'cibles' ->> 'traitee')::int = 1, 'bilan par service et par état de cible');
select tests.logout();

select tests.login((select chefsamu from u91));
select tests.throws($$select public.crise_op_fait_add((select d from k91), (select samu from k91), '{"kind":"interpellation"}')$$, 'service non engagé : aucune saisie', '42501');
select tests.ok((select count(*) from public.crise_op_cibles where dispositif_id = (select d from k91)) = 0, 'service non engagé : cibles invisibles');
select tests.throws($$select public.crise_op_bilan((select d from k91))$$, 'service non engagé : pas de bilan', 'P0002');
select tests.logout();

select tests.login((select prefet from u91));
select tests.ok((select count(*) from public.crise_journal where dispositif_id = (select d from k91) and action in ('op_cible', 'op_resultat')) >= 7, 'tout est tracé au journal');
delete from public.crise_op_faits where id = (select f1 from k91);
select tests.ok((select count(*) from public.crise_op_faits where id = (select f1 from k91)) = 1, 'un résultat ne se supprime pas');
select tests.logout();

-- OAD : modèles et résultats propres aux contrôles
select tests.ok((select count(*) from public.crise_modeles where code like 'OAD-%' and type = 'OPERATION' and subcategory = 'Opération anti-délinquance (OAD)') = 7, 'sept modèles OAD fournis (flux, péages, routiers…)');
select tests.login((select agentpn from u91));
select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"depistage","quantity":40}');
select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"retention_permis","quantity":2}');
select tests.ok(((public.crise_op_bilan((select d from k91))) -> 'totaux' ->> 'depistage')::numeric = 40, 'résultats OAD comptés au bilan');
select tests.throws($$select public.crise_op_fait_add((select d from k91), (select pn from k91), '{"kind":"inconnu"}')$$, 'type de résultat inconnu refusé', '22023');
select tests.logout();
