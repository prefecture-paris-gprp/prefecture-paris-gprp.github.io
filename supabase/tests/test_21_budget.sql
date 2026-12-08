-- Budget des services publics
create temp table u as select tests.create_user('Finances', '100000000000000001') as fin, tests.create_user('Policier', '600000000000000001') as cop,
  tests.create_user('Gendarme', '600000000000000002') as gend, tests.create_user('Paie', '100000000000000003') as pay;
grant select on u to authenticated;
insert into public.settings_versions(key, version, value) values ('budget.double_validation', 99, '{"actif": false, "seuil": 0}');
select tests.approve((select fin from u), array['budget.read', 'budget.manage', 'budget.decide', 'rh.write']);
select tests.approve((select pay from u), array['paie.hours', 'paie.validate', 'paie.pay', 'rh.write']);
create temp table k(pref uuid, pn uuid, gd uuid, req uuid, ctr uuid, fc uuid, ag uuid); grant all on k to authenticated, service_role;
update public.notification_events set enabled = true where code like 'budget_%';

select tests.login((select fin from u));
insert into k(pref) select id from public.budget_accounts where kind = 'prefecture';
update k set pn = public.budget_account_save(null, 'Police nationale', '1205629589515276359', true, 1),
  gd = public.budget_account_save(null, 'Gendarmerie', null, true, 2);
select tests.ok((select count(*) from public.budget_envelopes where account_id = (select pn from k)) = 3, 'un compte créé reçoit les enveloppes Salaires, Moyens et Économies');
select public.budget_adjust((select pref from k), null, 10000000, 'Dotation initiale');
select tests.throws($$select public.budget_transfer((select pref from k), null, (select pn from k),
  (select id from public.budget_envelopes where account_id = (select pn from k) and kind = 'moyens'), 20000000, 'Trop')$$, 'solde insuffisant refusé', '22023');
select tests.throws($$select public.budget_transfer((select pref from k), null, (select pn from k), null, 400000, 'Fonds de décembre')$$, 'les services n''ont pas de compte bancaire', '22023');
select tests.throws($$select public.budget_adjust((select pn from k), null, 1000, 'Dépôt')$$, 'aucun dépôt sur un service', '22023');
select public.budget_envelope_adjust((select id from public.budget_envelopes where account_id = (select pn from k) and kind = 'moyens'), 400000, 'Enveloppe de décembre');
select tests.ok((select (s ->> 'total')::bigint = 0 and (s -> 'envelopes' -> 1 ->> 'balance')::bigint = 400000 from (select public.budget_account_summary((select pn from k)) s) x),
  'allocation de l''enveloppe Moyens du service, sans compte bancaire');
select tests.ok(public.budget_account_summary((select pref from k)) ->> 'total' = '10000000', 'compte Préfecture inchangé');
select public.budget_member_add((select pn from k), '600000000000000001', 'Ilan TYREL', 'responsable');
select tests.logout();
select tests.ok((select count(*) from public.discord_outbox where event_type = 'budget_mouvement' and mention_role_id = '1205629589515276359') = 1,
  'Discord : enveloppe allouée, mention du rôle du service');

-- Espace du service
select tests.login((select cop from u));
select tests.ok((select count(*) from public.my_budget_accounts()) = 1, 'le policier accède à l''espace de son service');
select tests.ok((public.budget_account_summary((select pn from k)) -> 'envelopes' -> 1 ->> 'balance')::bigint = 400000, 'il voit ses enveloppes');
select tests.throws($$select public.budget_account_summary((select gd from k))$$, 'mais pas celui d''un autre service', '42501');
select tests.throws($$select public.budget_adjust((select pn from k), null, 1000, 'Je me sers')$$, 'il ne peut pas ajouter de fonds', '42501');
select tests.throws($$select public.budget_request_create((select pn from k), 'equipement', 'tres_urgent', null, '[{"designation":"Radios","quantite":1,"prixUnitaire":1}]')$$,
  'priorité invalide refusée', '22023');
update k set req = public.budget_request_create((select pn from k), 'equipement', 'prioritaire', 'Pas d''équipements pour certains effectifs',
  '[{"designation":"Radios","quantite":15,"prixUnitaire":3000},{"designation":"Menottes","quantite":8,"prixUnitaire":3500},{"designation":"Plaques II","quantite":50,"prixUnitaire":5000}]');
select tests.ok((select amount = 323000 and object = 'Radios et 2 autres articles' and status = 'recue' from public.budget_requests where id = (select req from k)),
  'demande enregistrée : montant et objet calculés');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select fin from u) and title like 'Nouvelle demande prioritaire de Police nationale%') = 1,
  'les finances reçoivent une notification');
select tests.ok((select count(*) from public.budget_documents where request_id = (select req from k) and kind = 'demande' and status = 'pending') = 1, 'bulletin de demande à produire');

select tests.login((select gend from u));
select tests.ok((select count(*) from public.budget_requests) = 0, 'un autre service ne voit pas la demande');
select tests.logout();

-- Précisions puis décision partielle
select tests.login((select fin from u));
select public.budget_request_ask((select req from k), 'Pour quelles unités ?');
select tests.logout();
select tests.ok((select status = 'precisions' from public.budget_requests where id = (select req from k)), 'précisions demandées');
select tests.ok((select count(*) from public.discord_outbox where event_type = 'budget_precisions') = 1, 'Discord : précisions au service');
select tests.login((select cop from u));
select public.budget_request_reply((select req from k), 'Brigade anticriminalité et PJ.');
select tests.logout();
select tests.ok((select status = 'recue' from public.budget_requests where id = (select req from k)), 'réponse du service : la demande revient aux finances');
select tests.login((select fin from u));
select tests.throws($$select public.budget_request_decide((select req from k), '[{"quantite":15},{"quantite":4}]')$$, 'une décision par article', '22023');
select tests.throws($$select public.budget_request_decide((select req from k), '[{"quantite":15},{"quantite":4},{"quantite":50}]')$$, 'motif obligatoire pour un accord partiel', '22023');
select tests.ok(public.budget_request_decide((select req from k), '[{"quantite":15},{"quantite":4,"motif":"Stock existant"},{"quantite":50}]') = 'partielle', 'accord partiel');
select tests.ok((select amount_granted = 309000 from public.budget_requests where id = (select req from k)), 'montant accordé calculé');
select tests.ok((public.budget_account_summary((select pn from k)) -> 'envelopes' -> 1 ->> 'balance')::bigint = 91000, 'enveloppe Moyens du service débitée');
select tests.ok((public.budget_account_summary((select pn from k)) ->> 'total')::bigint = 0
  and (public.budget_account_summary((select pref from k)) ->> 'total')::bigint = 9691000, 'montant accordé versé depuis le compte de la Préfecture');
select tests.throws($$select public.budget_request_ask((select req from k), 'encore ?')$$, 'demande close', 'P0002');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select cop from u) and title like 'Décision sur DM-%accordée en partie') = 1, 'le service est notifié de la décision');

-- Bulletin produit → envoi Discord avec l'image jointe
set role service_role;
select public.budget_document_result(id, (select pn from k) || '/' || ref || '.png', null) from public.budget_documents where kind = 'decision';
reset role;
select tests.ok((select payload -> 'attachment' ->> 'path' like '%.png' and mention_role_id = '1205629589515276359' from public.discord_outbox where event_type = 'budget_decision'),
  'Discord : décision avec le bulletin en image et la mention du service');

-- Contrats et prévisions : rien n'est débité sans validation
select tests.login((select fin from u));
update k set ctr = public.budget_contract_save((select pref from k), (select id from public.budget_envelopes where account_id = (select pref from k) and kind = 'moyens'),
  null, 'Trans''Fond', 'Transport de fonds', 5000, 'hebdomadaire', current_date - 7);
select tests.ok((select count(*) from public.budget_forecasts where contract_id = (select ctr from k) and status = 'prevue') >= 8, 'échéances hebdomadaires prévues');
select tests.ok((select count(*) from public.budget_movements where kind = 'contrat') = 0, 'aucun débit automatique');
update k set fc = (select id from public.budget_forecasts where contract_id = (select ctr from k) order by due_on limit 1);
select public.budget_forecast_validate((select fc from k), null, null, true);
select tests.ok((select count(*) from public.budget_movements where kind = 'contrat' and amount = -5000) = 1, 'validation : débit du contrat');
select tests.throws($$select public.budget_forecast_validate((select fc from k))$$, 'pas de double validation', 'P0002');
select public.budget_contract_end((select ctr from k), 'Fin du marché');
select tests.ok((select count(*) from public.budget_forecasts where contract_id = (select ctr from k) and status = 'prevue' and due_on > current_date) = 0, 'contrat terminé : échéances futures caduques');
select tests.logout();

-- Salaires versés : débit de l'enveloppe Salaires et état de paye
select tests.login((select pay from u));
update k set ag = public.rh_agent_save(null, jsonb_build_object('last_name', 'Lallement', 'first_name', 'Pierre', 'discord_id', '100000000000000099',
  'grade_id', (select id from public.grades where name = 'Agent service de la protection')), false, null);
select public.pay_set_hours((select ag from k), '2026-S47', 10);
select public.pay_validate('2026-S47', array[(select ag from k)]);
select tests.ok(public.pay_mark_paid(array(select id from public.payslips where agent_id = (select ag from k))) = 1, 'bulletin versé');
select tests.logout();
select tests.ok((select count(*) from public.budget_movements where kind = 'salaires' and amount < 0 and envelope_id is null) = 1, 'compte de la Préfecture débité des salaires');
select tests.ok((select count(*) from public.budget_envelope_movements m join public.budget_envelopes e on e.id = m.envelope_id
  where m.kind = 'salaires' and m.amount < 0 and e.kind = 'salaires' and e.account_id = (select pref from k)) = 1, 'enveloppe Salaires de la Préfecture débitée');
select tests.ok((select data -> 'lines' -> 0 ->> 'nom' = 'Pierre LALLEMENT' and data ->> 'period' = '2026-S47' from public.budget_documents where kind = 'etat_paye'), 'état de paye à produire');
select tests.ok((select ref = 'PY-2026S47-01' from public.budget_documents where kind = 'etat_paye'), 'état de paye : numéro séquentiel de la semaine');
update public.budget_accounts set discord_role_id = '1300000000000000077' where id = (select pref from k);
set role service_role;
select public.budget_document_result(id, 'pref/' || ref || '.png', null) from public.budget_documents where kind = 'etat_paye';
reset role;
select tests.ok((select payload -> 'mentions' = '["100000000000000099"]'::jsonb and mention_role_id is null and payload -> 'attachment' ->> 'path' like '%.png'
  from public.discord_outbox where event_type = 'budget_etat_paye'), 'Discord : état de paye qui mentionne les agents payés, sans rôle');
select tests.ok((select mention_mode = 'destinataire' from public.notification_events where code = 'budget_etat_paye'), 'état de paye : mode « personne concernée »');
select tests.login((select gend from u));
select tests.ok((select count(*) from public.budget_movements) = 0, 'registre des autres comptes invisible pour un service');
select tests.logout();
