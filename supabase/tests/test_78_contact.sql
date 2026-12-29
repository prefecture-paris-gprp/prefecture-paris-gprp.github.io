-- Espace Contact : messages (citoyen, entreprise, service public), réponses, rendez-vous au nom d'une organisation,
-- actions proposées par l'assistant
create temp table u as select tests.create_user('Accueil Pref', '100000000000000101') as staff,
  tests.create_user('Citoyen Contact', '500000000000000101') as citizen, tests.create_user('Patron Garage', '600000000000000101') as boss,
  tests.create_user('Associe Garage', '600000000000000102') as partner, tests.create_user('Chef Police', '700000000000000101') as chief,
  tests.create_user('Curieux', '500000000000000102') as other, tests.create_user('Agent RDV', '400000000000000101') as agent;
grant select on u to authenticated;
select tests.approve((select staff from u), array['contact.manage', 'rh.write']);
select tests.approve((select agent from u), array['citizens.requests']);
insert into public.companies(code, name, activity) values ('ENT-CT78', 'Garage Contact', 'Garage');
insert into public.company_access(company_id, discord_id, role)
  select id, d, 'dirigeant' from public.companies, unnest(array['600000000000000101', '600000000000000102']) d where code = 'ENT-CT78';
insert into public.budget_accounts(code, name, kind) values ('police-ct78', 'Police Contact', 'service');
insert into public.budget_account_members(account_id, discord_id, name, role) select id, '700000000000000101', 'Chef Police', 'responsable' from public.budget_accounts where code = 'police-ct78';
insert into public.services(code, name) values ('accueil-ct78', 'Accueil test 78');
insert into public.citizen_identities(profile_id, last_name, first_name, birth_date, id_number, image_path, status)
values ((select citizen from u), 'CONTACT', 'Citoyen', '1990-01-01', 'CNI0000781', 'x', 'verifie');
create temp table k(c1 uuid, c2 uuid, c3 uuid, agent uuid, rdv uuid, conv uuid, bot uuid);
grant all on k to authenticated, service_role;
insert into k default values;

-- Citoyen
select tests.login((select other from u));
select tests.throws($$select public.contact_send('citoyen', null, null, 'Sans carte', 'Bonjour')$$, 'citoyen sans carte d''identité vérifiée : message refusé', '42501');
select tests.logout();
select tests.login((select citizen from u));
select tests.ok(jsonb_array_length(public.contact_identities()) = 1, 'citoyen : une seule identité');
select tests.ok(exists (select 1 from public.contact_services() where name = 'Accueil test 78'), 'services destinataires listés');
update k set c1 = public.contact_send('citoyen', null, (select id from public.services where code = 'accueil-ct78'), 'Question sur un permis', 'Bonjour, comment faire ?');
select tests.throws($$select public.contact_send('entreprise', (select id from public.companies where code = 'ENT-CT78'), null, 'Pirate', 'x')$$, 'au nom d''une entreprise non représentée : refusé', '42501');
select tests.throws($$select public.contact_send('citoyen', null, null, 'ab', 'x')$$, 'objet trop court', '22023');
select tests.ok((select count(*) from public.contact_my_threads()) = 1, 'le citoyen voit son échange');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = (select staff from u) and category = 'contact' and link like '/contacts?id=%'), 'Préfecture notifiée');

select tests.login((select other from u));
select tests.ok((select count(*) from public.contact_threads) = 0, 'un autre compte ne voit pas l''échange');
select tests.throws($$select public.contact_reply((select c1 from k), 'Intrus')$$, 'ni ne peut y répondre', '42501');
select tests.throws($$select public.contact_inbox()$$, 'boîte de réception réservée', '42501');
select tests.logout();

select tests.login((select staff from u));
select tests.ok((select count(*) from public.contact_inbox() where unread) = 1, 'message non lu dans la boîte');
select public.contact_reply((select c1 from k), 'Présentez-vous au guichet.');
select tests.ok((select status = 'repondu' and assigned_to = (select staff from u) from public.contact_threads where id = (select c1 from k)), 'réponse : statut et prise en charge');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = (select citizen from u) and title like 'Réponse de la Préfecture%'), 'citoyen notifié de la réponse');

select tests.login((select citizen from u));
select tests.ok((select unread from public.contact_my_threads() where id = (select c1 from k)), 'réponse non lue côté citoyen');
select public.contact_mark_read((select c1 from k));
select tests.ok(not (select unread from public.contact_my_threads() where id = (select c1 from k)), 'marquée comme lue');
select public.contact_close((select c1 from k));
select public.contact_reply((select c1 from k), 'Merci, une dernière question.');
select tests.ok((select status from public.contact_threads where id = (select c1 from k)) = 'attente', 'répondre rouvre l''échange');
select tests.ok((select count(*) from public.contact_messages where thread_id = (select c1 from k)) = 3, 'fil complet visible');
select public.contact_send('citoyen', null, null, 'Deux', 'x'), public.contact_send('citoyen', null, null, 'Trois', 'x'),
  public.contact_send('citoyen', null, null, 'Quatre', 'x'), public.contact_send('citoyen', null, null, 'Cinq', 'x');
select tests.throws($$select public.contact_send('citoyen', null, null, 'Six', 'x')$$, 'limite de 5 nouveaux échanges par jour', '54000');
select tests.logout();

-- Entreprise : visible des autres dirigeants
select tests.login((select boss from u));
select tests.ok(public.contact_identities() @> '[{"kind":"entreprise","label":"Garage Contact"}]', 'identité entreprise proposée');
update k set c2 = public.contact_send('entreprise', (select id from public.companies where code = 'ENT-CT78'), null, 'Licence de dépannage', 'Demande d''information');
select tests.ok((select requester_label from public.contact_threads where id = (select c2 from k)) = 'Garage Contact', 'libellé : entreprise');
select tests.logout();
select tests.login((select partner from u));
select tests.ok(exists (select 1 from public.contact_my_threads() where id = (select c2 from k) and not mine), 'l''associé voit l''échange de l''entreprise');
select public.contact_reply((select c2 from k), 'Je complète la demande.');
select tests.logout();
select tests.ok(exists (select 1 from public.notifications where user_id = (select boss from u) and title like 'Nouveau message dans%'), 'le demandeur est prévenu du message de l''associé');

-- Service public
select tests.login((select chief from u));
update k set c3 = public.contact_send('service', (select id from public.budget_accounts where code = 'police-ct78'), null, 'Coordination', 'Réunion ?');
select tests.ok((select as_kind = 'service' and requester_label = 'Police Contact' from public.contact_threads where id = (select c3 from k)), 'message au nom du service public');
select tests.logout();

-- Rendez-vous au nom de l'entreprise (sans identité citoyenne)
select tests.login((select staff from u));
update k set agent = public.rh_agent_save(null, '{"last_name":"Rdv","first_name":"Alex","discord_id":"400000000000000101"}', false, null);
select tests.logout();
select tests.login((select agent from u));
select public.availability_save((select agent from k), true, 30, null,
  (select jsonb_agg(jsonb_build_object('weekday', d, 'start', '06:00', 'end', '05:59')) from generate_series(1, 7) d));
select public.availability_set_public((select agent from k), true);
select tests.logout();
create temp table s as select starts_at from public.citizen_free_slots((select agent from k), current_date + 2) order by starts_at limit 2;
grant select on s to authenticated;
select tests.login((select boss from u));
select tests.throws($$select public.contact_appointment_request((select agent from k), (select min(starts_at) from s), 'Visite', 'citoyen', null)$$, 'au nom propre : identité vérifiée exigée', '42501');
update k set rdv = public.contact_appointment_request((select agent from k), (select min(starts_at) from s), 'Contrôle du local', 'entreprise', (select id from public.companies where code = 'ENT-CT78'));
select tests.ok((select on_behalf from public.citizen_my_appointments() where id = (select rdv from k)) = 'Garage Contact', 'rendez-vous au nom de l''entreprise');
select tests.throws($$select public.contact_appointment_request((select agent from k), (select max(starts_at) from s), 'x', 'service', (select id from public.budget_accounts where code = 'police-ct78'))$$, 'au nom d''un service non représenté : refusé', '42501');
select tests.logout();
select tests.login((select agent from u));
select tests.ok((select on_behalf = 'Garage Contact' and as_kind = 'entreprise' from public.citizen_appointments_inbox() where id = (select rdv from k)), 'l''agent voit l''organisation');
select public.citizen_appointment_decide((select rdv from k), 'accepter', null);
select tests.logout();
select tests.ok((select status from public.citizen_appointments where id = (select rdv from k)) = 'accepte', 'rendez-vous accepté');

-- Assistant : action proposée puis confirmée
select tests.login((select citizen from u));
update k set conv = (public.chat_send('Envoie un message à l''accueil') ->> 'conversation')::uuid;
select tests.logout();
set role service_role;
update k set bot = public.chat_bot_post((select conv from k), 'Je vous propose d''envoyer ce message.', 'ia', null, '{"type":"ouvrir_page","titre":"Ouvrir la page Contact","chemin":"/citoyens/contact"}');
reset role;
select tests.ok((select action_status = 'propose' and not ask_feedback from public.chat_messages where id = (select bot from k)), 'action proposée enregistrée');
select tests.login((select other from u));
select tests.throws($$select public.chat_action_set((select bot from k), 'fait')$$, 'un autre compte ne peut pas confirmer', 'P0002');
select tests.logout();
select tests.login((select citizen from u));
select public.chat_action_set((select bot from k), 'fait', 'Page ouverte');
select tests.throws($$select public.chat_action_set((select bot from k), 'annule')$$, 'action déjà traitée', '55000');
select tests.ok(exists (select 1 from public.chat_messages where conversation_id = (select conv from k) and sender = 'systeme' and body like 'Action effectuée : Ouvrir la page Contact%'), 'résultat noté dans la conversation');
select tests.logout();
