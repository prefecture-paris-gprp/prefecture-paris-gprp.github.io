-- Espace citoyen : publications publiques, arrêtés, demandes de rendez-vous
create temp table u as select tests.create_user('Redacteur', '100000000000000081') as boss,
  tests.create_user('Agent Accueil', '400000000000000081') as agent, tests.create_user('Citoyen Lambda', '500000000000000081') as citizen,
  tests.create_user('Autre Citoyen', '500000000000000082') as other;
grant select on u to authenticated, anon;
select tests.approve((select boss from u), array['citizens.publish', 'rh.write', 'calendar.read']);
select tests.approve((select agent from u), array['citizens.requests']);
create temp table k(agent uuid, info uuid, arr uuid, arr2 uuid, req uuid, req2 uuid, req3 uuid);
grant all on k to authenticated, anon;
insert into k default values;

-- Publications
select tests.login((select boss from u));
update k set agent = public.rh_agent_save(null, '{"last_name":"Accueil","first_name":"Anna","discord_id":"400000000000000081"}', false, null);
update k set info = public.citizen_post_save(null, '{"kind":"information","title":"Fermeture exceptionnelle","body":"La Préfecture ferme lundi."}', true);
update k set arr = public.citizen_post_save(null, '{"kind":"arrete","title":"Interdiction des feux d''artifice","body":"Article 1 …","signed_by":"Le Préfet"}', true);
update k set arr2 = public.citizen_post_save(null, jsonb_build_object('kind', 'arrete', 'title', 'Arrêté futur', 'body', 'Article 1',
  'effective_from', (current_date + 10)::text), true);
select public.citizen_post_save(null, '{"kind":"information","title":"Brouillon secret","body":"…"}', false);
select tests.ok((select ref from public.citizen_posts where id = (select arr from k)) ~ '^[0-9]{4}-00001$', 'arrêté numéroté à la publication');
select tests.ok((select ref from public.citizen_posts where id = (select arr2 from k)) ~ '-00002$', 'numérotation continue');
select tests.throws($$select public.citizen_post_action((select arr from k), 'depublier')$$, 'un arrêté publié ne se retire pas', '22023');
select tests.throws($$select public.citizen_post_action((select arr from k), 'abroger')$$, 'abrogation sans motif refusée', '22023');
select tests.throws($$select public.citizen_post_save(null, '{"kind":"arrete","title":"Vide","body":""}', false)$$, 'arrêté sans texte refusé', '22023');
select tests.logout();

set role anon;
select tests.ok((select count(*) from public.citizen_posts_public('information')) = 1, 'sans connexion : seules les informations publiées sont visibles');
select tests.ok((select state from public.citizen_posts_public('arrete') where title = 'Arrêté futur') = 'a_venir', 'arrêté à venir');
select tests.ok((select state from public.citizen_posts_public('arrete') where signed_by = 'Le Préfet') = 'en_vigueur', 'arrêté en vigueur');
select tests.throws($$select * from public.citizen_posts$$, 'table illisible sans connexion', '42501');
select tests.throws($$select public.citizen_post_save(null, '{"kind":"information","title":"Pirate"}', true)$$, 'publication refusée sans connexion', '42501');
select tests.ok((select count(*) from public.citizen_booking_agents()) = 0, 'aucun agent ouvert au public par défaut');
reset role;

select tests.login((select boss from u));
select public.citizen_post_action((select arr from k), 'abroger', 'Remplacé');
select tests.logout();
set role anon;
select tests.ok((select state from public.citizen_posts_public('arrete') where signed_by = 'Le Préfet') = 'abroge', 'arrêté abrogé reste consultable comme abrogé');
reset role;

-- Agenda ouvert au public
select tests.login((select agent from u));
select public.availability_save((select agent from k), true, 30, null,
  (select jsonb_agg(jsonb_build_object('weekday', d, 'start', '06:00', 'end', '05:59')) from generate_series(1, 7) d));
select public.availability_set_public((select agent from k), true);
select tests.logout();
set role anon;
select tests.ok((select name from public.citizen_booking_agents()) = 'Anna ACCUEIL', 'agent ouvert visible du public');
select tests.ok((select count(*) from public.citizen_free_slots((select agent from k), current_date + 1)) > 10, 'créneaux libres visibles sans connexion');
select tests.throws($$select public.citizen_appointment_request((select agent from k), now() + interval '1 day', 'Motif')$$, 'demande refusée sans connexion', '42501');
reset role;

-- Demande d'un citoyen (compte en attente, sans demande d'accès)
-- Identité vérifiée (le parcours complet est testé dans test_46)
insert into public.citizen_identities(profile_id, last_name, first_name, birth_date, id_number, image_path, status)
values ((select citizen from u), 'LAMBDA', 'Jean, Pierre', '1990-04-07', 'CNI0000081', 'x', 'verifie');
create temp table s as select starts_at from public.citizen_free_slots((select agent from k), current_date + 2) order by starts_at limit 3;
grant select on s to authenticated;
select tests.login((select citizen from u));
update k set req = public.citizen_appointment_request((select agent from k), (select min(starts_at) from s), 'Carte grise');
select tests.throws($$select public.citizen_appointment_request((select agent from k), (select min(starts_at) from s), 'Doublon')$$, 'créneau déjà demandé', '22023');
select tests.ok((select count(*) from public.citizen_my_appointments()) = 1, 'le citoyen voit sa demande');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = (select agent from u) and title like 'Demande de rendez-vous citoyen%'), 'agent notifié');

select tests.login((select other from u));
select tests.throws($$select public.citizen_appointment_request((select agent from k), (select max(starts_at) from s), 'Sans carte')$$, 'rendez-vous refusé sans identité vérifiée', '42501');
select tests.ok((select count(*) from public.citizen_appointments) = 0, 'un autre citoyen ne voit pas la demande');
select tests.throws($$select public.citizen_appointment_decide((select req from k), 'accepter')$$, 'un citoyen ne peut pas accepter', '42501');
select tests.throws($$select public.citizen_appointment_cancel((select req from k))$$, 'ni annuler la demande d''un autre', 'P0002');
select tests.logout();

-- L'agent accepte : rendez-vous au calendrier + visiteur attendu
select tests.login((select agent from u));
select tests.ok((select count(*) from public.citizen_appointments_inbox() where mine) = 1, 'boîte de l''agent');
select public.citizen_appointment_decide((select req from k), 'accepter', 'À bientôt');
select tests.logout();
select tests.ok((select status = 'accepte' and appointment_id is not null and scheduled_start = requested_start from public.citizen_appointments where id = (select req from k)), 'demande acceptée');
select tests.ok((select expected_visitor and visitor_last_name = 'LAMBDA' and visitor_first_name = 'Jean' and visitor_birth_date = '1990-04-07' and visitor_discord_id = '500000000000000081'
  from public.appointments a join public.citizen_appointments c on c.appointment_id = a.id where c.id = (select req from k)), 'rendez-vous créé au calendrier, visiteur attendu');
select tests.ok(exists (select 1 from public.notifications where user_id = (select citizen from u) and title like 'Rendez-vous accepté%'), 'citoyen notifié de l''acceptation');

-- Contre-proposition, déclinée puis acceptée
select tests.login((select citizen from u));
update k set req2 = public.citizen_appointment_request((select agent from k), (select max(starts_at) from s), 'Permis');
select tests.logout();
select tests.login((select agent from u));
select tests.throws($$select public.citizen_appointment_decide((select req2 from k), 'proposer', null, (select min(starts_at) from s))$$, 'contre-proposition sur un créneau occupé refusée', '22023');
select public.citizen_appointment_decide((select req2 from k), 'proposer', 'Plutôt le lendemain', (select min(starts_at) from s) + interval '1 day');
select tests.throws($$select public.citizen_appointment_decide((select req2 from k), 'accepter')$$, 'acceptation impossible pendant la contre-proposition', '22023');
select tests.logout();
select tests.login((select citizen from u));
select public.citizen_appointment_respond((select req2 from k), true);
select tests.ok((select status = 'accepte' and scheduled_start = proposed_start from public.citizen_appointments where id = (select req2 from k)), 'contre-proposition acceptée par le citoyen');
update k set req3 = public.citizen_appointment_request((select agent from k), (select starts_at from s order by starts_at offset 1 limit 1), 'Renseignement');
select tests.logout();
select tests.login((select agent from u));
select public.citizen_appointment_decide((select req3 from k), 'refuser', 'Adressez-vous au guichet');
select tests.logout();
select tests.ok((select status from public.citizen_appointments where id = (select req3 from k)) = 'refuse', 'demande refusée');

-- Annulation côté calendrier répercutée ; annulation par le citoyen répercutée au calendrier
select tests.login((select agent from u));
select public.appointment_set_status((select appointment_id from public.citizen_appointments where id = (select req2 from k)), 'annule', 'Imprévu');
select tests.logout();
select tests.ok((select status from public.citizen_appointments where id = (select req2 from k)) = 'annule', 'annulation au calendrier répercutée au citoyen');
select tests.login((select citizen from u));
select public.citizen_appointment_cancel((select req from k), 'Empêchement');
select tests.logout();
select tests.ok((select a.status from public.appointments a join public.citizen_appointments c on c.appointment_id = a.id where c.id = (select req from k)) = 'annule',
  'annulation par le citoyen répercutée au calendrier');
