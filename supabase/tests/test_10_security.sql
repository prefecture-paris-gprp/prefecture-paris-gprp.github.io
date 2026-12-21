-- §22-28 / §41 Sécurité : registre, correspondances, alerte rouge, objets, incidents, notes
create temp table u as select
  tests.create_user('Accueil', '100000000000000020') as accueil,
  tests.create_user('Garde', '100000000000000030') as garde,
  tests.create_user('Chef sécurité', '100000000000000031') as chef,
  tests.create_user('Adjoint sécurité', '100000000000000032') as adjoint,
  tests.create_user('Autre', '100000000000000033') as other;
grant select on u to authenticated;
select tests.approve((select accueil from u), array['calendar.write', 'calendar.override', 'rh.write']);
select tests.approve((select garde from u), array['security.visitors', 'security.items', 'security.notes']);
select tests.approve((select chef from u), array['security.visitors', 'security.items', 'security.notes', 'security.watchlist', 'security.watchlist_write']);
select tests.approve((select adjoint from u), array['security.watchlist', 'security.watchlist_write']);
select tests.approve((select other from u), array['calendar.read']);

create temp table k(host uuid, appt uuid, sig uuid, v1 uuid, v2 uuid, v3 uuid, i1 uuid, i2 uuid, i3 uuid, n1 uuid); grant all on k to authenticated;

-- Rendez-vous avec visiteur attendu, dans 1 heure
select tests.login((select accueil from u));
insert into k(host) select public.rh_agent_save(null, '{"last_name":"Podil","first_name":"Damien","discord_id":"400000000000000040"}', false, null);
update k set appt = public.appointment_save(null, jsonb_build_object('visitor_last_name', 'Carter', 'visitor_first_name', 'Ethan', 'visitor_birth_date', '1990-07-21',
  'reason', 'Restitution de documents', 'starts_at', now() + interval '1 hour', 'duration_minutes', 30, 'host_agent_id', (select host from k), 'expected_visitor', true), 'Test');
select tests.logout();

-- Signalement : créé, validé par une autre personne
select tests.login((select chef from u));
update k set sig = public.watchlist_save(null, '{"last_name":"Carter","first_name":"Ethan","birth_date":"1990-07-21","level":"prioritaire",
  "reason":"Possession d''un sabre lors d''une palpation","instructions":"Palpation systématique","valid_until":"2099-01-01"}');
select tests.throws($$select public.watchlist_transition((select sig from k), 'valider')$$, 'l''auteur ne peut pas valider son propre signalement', '42501');
select tests.logout();
select tests.login((select adjoint from u));
select public.watchlist_transition((select sig from k), 'valider');
select tests.logout();

-- Agent sans habilitation signalements : ne voit rien du signalement
select tests.login((select garde from u));
select tests.ok((select count(*) from public.watchlist_entries) = 0, 'un agent sans habilitation ne voit pas les signalements');
select tests.ok((public.security_lookup('Carter', 'Ethan', '1990-07-21', null) -> 'watchlist') = '[]' and
  not (public.security_lookup('Carter', 'Ethan', '1990-07-21', null) ->> 'watchlist_checked')::boolean, '… ni dans le contrôle d''entrée');
select tests.ok(jsonb_array_length(public.security_lookup('Carter', 'Ethan', '1990-07-21', null) -> 'appointments') = 1, 'il voit en revanche le rendez-vous prévu');
select tests.logout();

-- Signalement confirmé + rendez-vous : affichage simultané
select tests.login((select chef from u));
create temp table lk as select public.security_lookup('CARTER', 'Éthan', '1990-07-21', null) as r;
select tests.ok((select (r ->> 'red_alert')::boolean from lk), 'ALERTE ROUGE : correspondance confirmée (nom, prénom, date de naissance ; casse et accents ignorés)');
select tests.ok((select jsonb_array_length(r -> 'appointments') = 1 and r -> 'appointments' -> 0 ->> 'host_name' = 'Damien PODIL'
  and r -> 'appointments' -> 0 ->> 'authorized_reason' = 'Restitution de documents' from lk),
  'affichage simultané : rendez-vous prévu, heure, agent, motif autorisé — le rendez-vous ne masque pas le signalement');
-- Nom seul : jamais certain
select tests.ok((select (r ->> 'to_verify')::boolean and not (r ->> 'red_alert')::boolean from (select public.security_lookup('Carter', null, null, null) r) x),
  'nom seul : « correspondance à vérifier », pas d''alerte rouge');
select tests.ok((select (r ->> 'red_alert')::boolean from (select public.security_lookup('Inconnu', null, null, null) r) x) = false, 'aucune correspondance');
select tests.logout();

-- Arrivée du visiteur avec rendez-vous (enregistrée par un agent non habilité aux signalements)
select tests.login((select garde from u));
update k set v1 = (public.security_register_arrival(jsonb_build_object('last_name', 'Carter', 'first_name', 'Ethan', 'birth_date', '1990-07-21',
  'reason', 'Restitution de documents', 'expected_visitor_id', (select id from public.expected_visitors where appointment_id = (select appt from k)))) ->> 'visit_id')::uuid;
select tests.ok((select kind = 'rendez_vous' and match_status is null and alert_entry_id is null from public.visits_registry where id = (select v1 from k)),
  'visiteur avec rendez-vous enregistré ; l''alerte n''est pas révélée à un agent non habilité');
select tests.throws($$select * from public.visits$$, 'la table brute du registre n''est pas lisible directement', '42501');
select tests.logout();
select tests.ok((select status from public.expected_visitors where appointment_id = (select appt from k)) = 'arrive', 'visiteur attendu marqué « arrivé »');
select tests.ok((select match_status = 'confirme' and alert_entry_id = (select sig from k) from public.visits where id = (select v1 from k)), 'alerte enregistrée côté serveur');
select tests.ok((select count(*) from public.notifications where user_id = (select chef from u) and title like 'ALERTE ROUGE%') = 1, 'les agents habilités sont alertés');
select tests.ok((select count(*) from public.watchlist_checks where visit_id = (select v1 from k)) = 1, 'consultation journalisée');
select tests.ok((select status from public.appointments where id = (select appt from k)) = 'prevu', 'le signalement n''annule pas le rendez-vous');
select tests.login((select chef from u));
select tests.ok((select match_status = 'confirme' from public.visits_registry where id = (select v1 from k)), 'l''agent habilité voit l''alerte au registre');
select tests.logout();

-- Visiteur spontané, correspondance ambiguë puis décision humaine
select tests.login((select garde from u));
update k set v2 = (public.security_register_arrival('{"last_name":"Carter","first_name":"Ethan","reason":"Renseignement"}') ->> 'visit_id')::uuid;
select tests.ok((select kind from public.visits_registry where id = (select v2 from k)) = 'spontane', 'visiteur spontané enregistré');
select tests.logout();
select tests.ok((select match_status from public.visits where id = (select v2 from k)) = 'a_verifier', 'sans date de naissance : correspondance à vérifier');
select tests.login((select chef from u));
select tests.throws($$select public.security_resolve_match((select id from public.watchlist_checks where visit_id = (select v2 from k)), 'ecartee', '')$$, 'décision sans motif refusée', '22023');
select public.security_resolve_match((select id from public.watchlist_checks where visit_id = (select v2 from k)), 'ecartee', 'Homonyme : vérification de la pièce d''identité');
select tests.ok((select match_status from public.visits_registry where id = (select v2 from k)) = 'aucun', 'correspondance écartée après vérification humaine');
select tests.logout();

-- Plusieurs objets, restitution complète et partielle, non rendu, clôture impossible sans statut
select tests.login((select garde from u));
update k set v3 = (public.security_register_arrival('{"last_name":"Podil","first_name":"Damien","reason":"Test"}') ->> 'visit_id')::uuid;
update k set i1 = public.security_deposit_item((select v3 from k), '{"item_type":"Arme intermédiaire","description":"Tazer","quantity":1,"storage_location":"Casier 3"}'),
             i2 = public.security_deposit_item((select v3 from k), '{"item_type":"Arme intermédiaire","description":"Matraque","quantity":1}'),
             i3 = public.security_deposit_item((select v3 from k), '{"item_type":"Téléphone","description":"Téléphone portable","quantity":2}');
select tests.ok((select count(distinct receipt) from public.visit_items where visit_id = (select v3 from k)) = 3, 'plusieurs objets, chacun avec son reçu');
select tests.throws($$select public.security_checkout((select v3 from k), null, jsonb_build_array(jsonb_build_object('item_id', (select i1 from k), 'outcome', 'rendu'))) $$,
  'clôture impossible sans statut pour chaque objet', '22023');
select tests.throws($$select public.security_checkout((select v3 from k), null, jsonb_build_array(
  jsonb_build_object('item_id', (select i1 from k), 'outcome', 'rendu'), jsonb_build_object('item_id', (select i2 from k), 'outcome', 'non_rendu'),
  jsonb_build_object('item_id', (select i3 from k), 'outcome', 'partiel', 'reason', 'Un seul téléphone restitué'))) $$,
  'objet non rendu sans motif refusé', '22023');
select public.security_checkout((select v3 from k), 'RAS', jsonb_build_array(
  jsonb_build_object('item_id', (select i1 from k), 'outcome', 'rendu'),
  jsonb_build_object('item_id', (select i2 from k), 'outcome', 'non_rendu', 'reason', 'Saisie conservatoire'),
  jsonb_build_object('item_id', (select i3 from k), 'outcome', 'partiel', 'reason', 'Un seul téléphone restitué')));
select tests.logout();
select tests.ok((select status from public.visit_items where id = (select i1 from k)) = 'restitue', 'restitution complète');
select tests.ok((select status from public.visit_items where id = (select i3 from k)) = 'restitue_partiel', 'restitution partielle');
select tests.ok((select status = 'non_restitue' and incident_id is not null from public.visit_items where id = (select i2 from k)), 'objet non rendu : incident créé et rattaché');
select tests.ok((select count(*) from public.security_incidents where visit_id = (select v3 from k)) = 2, 'un incident par objet non restitué intégralement');
select tests.ok((select status = 'sorti' and departed_by_name is not null from public.visits where id = (select v3 from k)), 'sortie enregistrée avec l''agent');
select tests.ok((select count(*) from public.visit_item_history where item_id = (select i2 from k)) = 2, 'historique individuel de chaque objet');
select tests.login((select garde from u));
select tests.throws($$update public.visit_items set status = 'restitue' where id = (select i2 from k)$$, 'aucune modification directe d''un objet par l''API', '42501');
select tests.logout();

-- Notes : correction sans écrasement ; notes restreintes
select tests.login((select garde from u));
update k set n1 = public.security_note_add('visit', (select v3 from k), 'observation', 'standard', 'Visiteur calme');
select public.security_note_add(null, null, 'observation', 'standard', 'Visiteur agité', (select n1 from k), 'Erreur de saisie');
select tests.throws($$select public.security_note_add('visit', (select v3 from k), 'consigne', 'restreint', 'Info sensible')$$, 'note restreinte réservée', '42501');
select tests.logout();
select tests.ok((select count(*) from public.security_notes where visit_id = (select v3 from k)) = 2
  and (select body from public.security_notes where id = (select n1 from k)) = 'Visiteur calme', 'la note d''origine est conservée, la correction est chaînée');
select tests.throws($$update public.security_notes set body = 'x' where id = (select n1 from k)$$, 'une note ne peut pas être modifiée', '42501');
select tests.login((select chef from u));
select public.security_note_add('visit', (select v3 from k), 'consigne', 'restreint', 'Surveillance renforcée');
select tests.logout();
select tests.login((select garde from u));
select tests.ok((select count(*) from public.security_notes) = 2, 'un agent non habilité ne lit pas les notes restreintes');
select tests.logout();

-- Fiche visiteur : historique et rapprochement contrôlé (jamais automatique)
select tests.ok((select count(*) from public.visitors where private.norm_name(last_name) = 'carter') = 2, 'deux fiches homonymes : aucune fusion automatique');
select tests.login((select chef from u));
select tests.throws($$select public.visitor_merge((select visitor_id from public.visits_registry where id = (select v1 from k)), (select visitor_id from public.visits_registry where id = (select v2 from k)), '')$$,
  'rapprochement sans motif refusé', '22023');
select public.visitor_merge((select visitor_id from public.visits_registry where id = (select v1 from k)), (select visitor_id from public.visits_registry where id = (select v2 from k)), 'Même personne : identité vérifiée');
select tests.logout();
select tests.ok((select count(*) from public.visits where visitor_id = (select visitor_id from public.visits where id = (select v1 from k))) = 2
  and (select count(*) from public.visitor_merges) = 1, 'rapprochement historisé, passages regroupés');

-- Levée du signalement
select tests.login((select adjoint from u));
select tests.throws($$select public.watchlist_transition((select sig from k), 'lever', '')$$, 'levée sans motif refusée', '22023');
select public.watchlist_transition((select sig from k), 'lever', 'Fin de la mesure');
select tests.logout();
select tests.ok((select count(*) from public.watchlist_history where entry_id = (select sig from k)) = 3, 'historique du signalement (création, validation, levée)');
select tests.login((select chef from u));
select tests.ok(not (public.security_lookup('Carter', 'Ethan', '1990-07-21', null) ->> 'red_alert')::boolean, 'signalement levé : plus d''alerte');
select tests.logout();

-- Absence au rendez-vous
select tests.login((select accueil from u));
update k set appt = public.appointment_save(null, jsonb_build_object('visitor_last_name', 'Absent', 'reason', 'Test', 'starts_at', now() + interval '2 hours',
  'duration_minutes', 30, 'host_agent_id', (select host from k), 'expected_visitor', true), 'Test');
select tests.logout();
select tests.login((select garde from u));
select public.security_mark_absent((select id from public.expected_visitors where appointment_id = (select appt from k)), 'Ne s''est pas présenté');
select tests.logout();
select tests.ok((select status from public.appointments where id = (select appt from k)) = 'absent'
  and (select status from public.expected_visitors where appointment_id = (select appt from k)) = 'absent', 'absent au rendez-vous : calendrier et Sécurité alignés');

-- Hors Sécurité : aucun accès
select tests.login((select other from u));
select tests.ok((select count(*) from public.visits_registry) = 0 and (select count(*) from public.visitors) = 0 and (select count(*) from public.visit_items) = 0,
  'un agent hors Sécurité ne voit ni registre, ni fiches, ni objets');
select tests.throws($$select public.security_lookup('Carter', null, null, null)$$, 'ni le contrôle d''entrée', '42501');
select tests.logout();

-- Fiche de signalement : photo et signalement détaillé
create function tests.watch115(p uuid) returns public.watchlist_entries language sql security definer set search_path = '' as $$ select * from public.watchlist_entries where id = p $$;
grant execute on function tests.watch115(uuid) to authenticated;
create temp table k115(id uuid); grant all on k115 to authenticated;
select tests.login((select chef from u));
insert into k115 select public.watchlist_save(null, jsonb_build_object('last_name', 'Fiche', 'first_name', 'Test', 'level', 'actif', 'reason', 'Vol à l''étalage',
  'instructions', 'Ne pas intervenir seul', 'photo_path', '0b6e1c9e-8a7f-4a52-9c1e-2f3d4c5b6a71.jpg',
  'details', jsonb_build_object('taille', '1m80', 'signes', 'Tatouage main droite', 'arme', true, 'fuite', false, 'inconnu', 'x', 'cheveux', '  ')));
select tests.ok((select photo_path = '0b6e1c9e-8a7f-4a52-9c1e-2f3d4c5b6a71.jpg' and details = '{"taille": "1m80", "signes": "Tatouage main droite", "arme": true}'::jsonb
  from tests.watch115((select id from k115))), 'photo et signalement détaillé enregistrés (champs inconnus et vides ignorés)');
select tests.throws($$select public.watchlist_save(null, '{"last_name":"X","level":"actif","reason":"r","photo_path":"../autre.jpg"}')$$, 'chemin de photo refusé', '22023');
select tests.throws($$select public.watchlist_save(null, jsonb_build_object('last_name', 'X', 'level', 'actif', 'reason', 'r', 'details', jsonb_build_object('taille', repeat('x', 200))))$$, 'champ trop long refusé', '22023');
select public.watchlist_save((select id from k115), jsonb_build_object('last_name', 'Fiche', 'level', 'actif', 'reason', 'Vol', 'details', '{}'::jsonb), 'Photo retirée');
select tests.ok((select photo_path is null and details = '{}'::jsonb from tests.watch115((select id from k115))), 'photo et détails modifiables');
select tests.logout();
