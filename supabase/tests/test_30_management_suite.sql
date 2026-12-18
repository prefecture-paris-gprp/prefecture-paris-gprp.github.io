-- Gestion : tâches, recrutement, formations, entretiens, licences, contrôles, classement, export, direction
create temp table u as select tests.create_user('Chef', '100000000000000141') as chef, tests.create_user('Agent', '100000000000000142') as agent,
  tests.create_user('Candidat', '100000000000000143') as cand, tests.create_user('Patron', '500000000000000141') as boss,
  tests.create_user('Autre', '100000000000000144') as other;
grant select on u to authenticated;
select tests.approve((select chef from u), array['tasks.manage', 'rh.recruit', 'rh.write', 'rh.read', 'rh.trainings', 'rh.evaluations', 'licences.manage',
  'finance.controls', 'finance.read', 'finance.rules', 'companies.manage', 'admin.backup', 'direction.read']);
select tests.approve((select agent from u), array[]::text[]);
select tests.approve((select other from u), array[]::text[]);
create temp table k(ag uuid, t uuid, o uuid, app uuid, tr uuid, ev uuid, lt uuid, lr uuid, co uuid, ct uuid, newagent uuid); grant all on k to authenticated;

select tests.login((select chef from u));
insert into k(ag) select public.rh_agent_save(null, '{"last_name":"Petit","first_name":"Léa","discord_id":"100000000000000142"}', false, null);
update k set co = public.company_create('Bahamas', 'Restauration', '500000000000000141', 'Patron', 'aucune', null, 't');
-- 1. Tâches
update k set t = public.task_save(null, 'Préparer le rapport', null, (select agent from u), null, current_date - 1, 'haute', '/rh/agents');
select tests.logout();
select tests.login((select agent from u));
select tests.ok((select count(*) from public.tasks) = 1, 'l’agent voit sa tâche');
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) x where x ->> 'cle' = 'taches'), 'tâche dans « À faire »');
select tests.throws($$select public.task_save(null, 'X', null, (select chef from u), null, null, 'normale', null)$$, 'attribuer à autrui réservé', '42501');
select public.task_save(null, 'Note perso', null, (select agent from u), null, null, 'normale', null);
select public.task_set_status((select t from k), 'faite');
select tests.throws($$select public.task_set_status((select t from k), 'annulee')$$, 'seul l’auteur annule', '42501');
select tests.logout();
select tests.login((select other from u));
select tests.ok((select count(*) from public.tasks) = 0, 'tâches invisibles pour les autres');
select tests.logout();

-- 2. Recrutement
select tests.login((select chef from u));
update k set o = public.job_opening_save(null, 'Agent de sécurité', null, 'Surveillance', true);
select tests.logout();
select tests.login((select cand from u));
update k set app = public.application_submit((select o from k), 'Jean', 'Candidat', '1995-02-01', null, 'Je souhaite rejoindre la Préfecture.', null, 'Soirs');
select tests.throws($$select public.application_submit(null, 'Jean', 'Candidat', null, null, 'Encore une candidature', null, null)$$, 'une seule candidature en cours', '22023');
select tests.ok((select count(*) from public.applications) = 1, 'le candidat voit sa candidature');
select tests.logout();
select tests.login((select chef from u));
select tests.throws($$select public.application_set_status((select app from k), 'entretien', null, null)$$, 'date d’entretien obligatoire', '22023');
select public.application_set_status((select app from k), 'entretien', 'Bureau RH', '2026-12-05 19:00+00');
select public.application_note_add((select app from k), 'Bon profil');
update k set newagent = public.application_hire((select app from k), null, null, 'Agent de sécurité');
select tests.ok((select status = 'acceptee' and agent_id = (select newagent from k) from public.applications where id = (select app from k)), 'candidat recruté : fiche agent créée');

-- 3. Formations
update k set tr = public.training_save(null, 'Armement', 'habilitation', null, 1, true);
select public.agent_training_add((select ag from k), (select tr from k), current_date - 10, 'Instructeur', null);
select tests.ok((select expires_on = (current_date - 10 + interval '1 month')::date from public.agent_trainings), 'date d’expiration calculée');
select tests.throws($$select public.agent_training_add((select ag from k), (select tr from k), (now() at time zone 'Europe/Paris')::date + 1, null, null)$$, 'date future refusée', '22023');

-- 4. Entretiens
update k set ev = public.evaluation_save(null, (select ag from k), 'annuelle', 'Entretien 2026', current_date, '{"Ponctualité":4,"Tenue et présentation":5}', 'Sérieuse', null, '[{"texte":"Formation premiers secours"}]', 'Très bien');
select tests.throws($$select public.evaluation_save(null, (select ag from k), 'annuelle', 'X', current_date, '{"Ponctualité":7}', null, null, '[]', null)$$, 'note de 1 à 5', '22023');
select tests.logout();
select tests.login((select agent from u));
select tests.ok((select count(*) from public.evaluations) = 0, 'brouillon invisible pour l’agent');
select tests.ok((select count(*) from public.agent_trainings) = 1, 'l’agent voit ses habilitations');
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) x where x ->> 'cle' = 'mes_habilitations'), 'habilitation qui expire dans « À faire »');
select tests.logout();
select tests.login((select chef from u));
select public.evaluation_share((select ev from k));
select tests.throws($$select public.evaluation_save((select ev from k), (select ag from k), 'annuelle', 'Modif', current_date, '{}', null, null, '[]', null)$$, 'partagée non modifiable', '22023');
select tests.logout();
select tests.login((select agent from u));
select public.evaluation_acknowledge((select ev from k), 'Merci');
select tests.ok((select status = 'signee' and agent_comment = 'Merci' from public.evaluations), 'entretien signé par l’agent');
select tests.logout();

-- 5. Licences
select tests.login((select chef from u));
update k set lt = public.licence_type_save(null, 'Licence de débit de boissons', null, 'Statuts', 6, 50000, true, true);
select tests.logout();
select tests.login((select boss from u));
select tests.throws($$select public.licence_request_submit((select lt from k), null, 'Bar', null)$$, 'entreprise obligatoire', '42501');
update k set lr = public.licence_request_submit((select lt from k), (select co from k), 'Ouverture d’un bar', null);
select tests.logout();
select tests.login((select chef from u));
select tests.throws($$select public.licence_decide((select lr from k), 'complement', '', null)$$, 'motif du complément obligatoire', '22023');
select public.licence_decide((select lr from k), 'complement', 'Merci de joindre les statuts', null);
select tests.logout();
select tests.login((select boss from u));
select public.licence_message_add((select lr from k), 'Voici les statuts', null);
select tests.ok((select status = 'instruction' from public.licence_requests), 'réponse : retour en instruction');
select tests.logout();
insert into storage.objects(bucket_id, name) values ('licences', '11111111-2222-4333-8444-555555555555/statuts.pdf');
select tests.login((select boss from u));
select public.licence_message_add((select lr from k), 'Statuts signés', '[{"path":"11111111-2222-4333-8444-555555555555/statuts.pdf","name":"statuts.pdf"}]');
select tests.ok((select m.body = 'Statuts signés' from public.licence_files f join public.licence_messages m on m.id = f.message_id), 'pièce jointe rattachée à son message');
select tests.logout();
select tests.login((select chef from u));
select public.licence_decide((select lr from k), 'accordee', null, '2026-12-01');
select tests.ok((select number like 'AUT-2026-%' and valid_until = '2027-06-01' from public.licence_requests), 'autorisation numérotée, validité calculée');
select tests.logout();
select tests.login((select other from u));
select tests.ok((select count(*) from public.licence_requests) = 0, 'demande invisible pour un tiers');
select tests.logout();

-- 6. Contrôles fiscaux
select tests.login((select chef from u));
update k set ct = public.tax_control_open((select co from k), 'ciblage', 'Écart de chiffre d’affaires', '2026-S45 à S47');
select tests.throws($$select public.tax_control_open((select co from k), 'ciblage', null, null)$$, 'un seul contrôle en cours', '22023');
select public.tax_control_convoke((select ct from k), '2026-12-03 19:00+00', 'Préfecture', null);
select tests.throws($$select public.tax_control_close((select ct from k), 'redressement', 'Écart constaté', 0)$$, 'montant du redressement obligatoire', '22023');
select public.tax_control_close((select ct from k), 'redressement', 'Écart constaté sur 3 semaines', 120000);
select tests.ok((select kind = 'redressement' and amount = 120000 from public.company_penalties where id = (select penalty_id from public.tax_controls)), 'redressement créé');
select tests.ok(public.tax_control_draw(5, 8) = 0, 'tirage : entreprise contrôlée récemment exclue');
select tests.logout();
select tests.login((select boss from u));
select tests.ok((select conclusion = 'redressement' and findings is not null from public.company_controls((select co from k))), 'l’entreprise voit la conclusion');
select tests.throws($$select count(*) from public.company_controls(gen_random_uuid())$$, 'pas les contrôles des autres', '42501');
select tests.logout();

-- 7. Classement
select tests.login((select other from u));
select tests.throws($$select public.companies_ranking('2026-S47')$$, 'classement non publié', '42501');
select tests.logout();
select tests.login((select chef from u));
select public.ranking_settings_save(true, false, 10);
select tests.logout();
select tests.login((select other from u));
select tests.ok((public.companies_ranking('2026-S47') ->> 'montants')::boolean = false, 'classement publié sans montants');
select tests.logout();

-- 8. Export et 9. Direction
select tests.login((select chef from u));
select tests.ok(jsonb_array_length(public.admin_export('agents')) >= 2, 'export des agents');
select tests.throws($$select public.admin_export('mots_de_passe')$$, 'jeu inconnu refusé', '22023');
select tests.ok((public.admin_full_backup() -> 'tables' -> 'agents') is not null, 'sauvegarde complète');
select tests.ok((public.direction_stats(4) ->> 'effectif')::int >= 2 and jsonb_array_length(public.direction_stats(4) -> 'semaines') = 4, 'statistiques de la direction');
select tests.logout();
select tests.login((select agent from u));
select tests.throws($$select public.direction_stats(4)$$, 'direction réservée', '42501');
select tests.throws($$select public.admin_export('agents')$$, 'export réservé', '42501');
select tests.logout();
