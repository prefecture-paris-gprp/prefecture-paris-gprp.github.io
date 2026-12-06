-- Assistance : conversation, avis sur la réponse, conseiller, clôture, administration.
create temp table u as select tests.create_user('Usager chat', '100000000000000621') as usr,
  tests.create_user('Conseiller chat', '100000000000000622') as adv, tests.create_user('Autre chat', '100000000000000623') as oth,
  tests.create_user('Admin chat', '100000000000000624') as adm;
grant select on u to authenticated, service_role;
select tests.approve((select usr from u)); select tests.approve((select oth from u));
select tests.approve((select adv from u), array['chat.conseiller']);
select tests.approve((select adm from u), array['chat.admin']);
create temp table k(conv uuid, bot uuid, conv2 uuid);
insert into k default values;
grant all on k to authenticated, service_role;

-- Personne : premier message, conversation créée en mode « bot ».
select tests.login((select usr from u));
select tests.ok((public.chat_public_config() ->> 'enabled')::boolean and not (public.chat_public_config() ->> 'online')::boolean, 'bulle active, aucun conseiller');
select tests.throws($$select public.chat_send('   ')$$, 'message vide', '22023');
update k set conv = (public.chat_send('Comment signer mon contrat ?') ->> 'conversation')::uuid;
select tests.ok((select (public.chat_send('Encore une question') ->> 'conversation')::uuid = conv from k), 'une seule conversation ouverte');
select tests.ok((select status = 'bot' from public.chat_conversations where id = (select conv from k)), 'conversation en mode assistant');
select tests.throws($$select public.chat_take((select conv from k))$$, 'prise en charge réservée aux conseillers', '42501');
select tests.throws($$select public.chat_inbox()$$, 'boîte des conseillers réservée', '42501');
select tests.throws($$select public.chat_bot_post((select conv from k), 'x')$$, 'réponse du bot : clé de service', '42501');

-- Autre personne : ne voit rien.
select tests.login((select oth from u));
select tests.ok((select count(*) = 0 from public.chat_messages), 'messages d''autrui invisibles');
select tests.throws($$select public.chat_escalate((select conv from k))$$, 'escalade : propriétaire seulement', 'P0002');
select tests.throws($$select public.chat_close((select conv from k))$$, 'clôture : pas pour autrui', 'P0002');

-- Bot (Edge Function, clé de service).
select tests.logout();
set role service_role;
select tests.ok((public.chat_bot_context((select conv from k), (select oth from u)) ->> 'ok')::boolean = false, 'contexte : mauvais propriétaire refusé');
select tests.ok((public.chat_bot_context((select conv from k), (select usr from u)) ->> 'ok')::boolean, 'contexte : dernier message de la personne');
select tests.ok(jsonb_array_length(public.chat_bot_context((select conv from k), (select usr from u)) -> 'faq') >= 1, 'contexte : réponses automatiques');
update k set bot = public.chat_bot_post((select conv from k), 'Ouvrez « Mes contrats ».', 'faq', 'HTTP 429 : quota');
select tests.ok((public.chat_bot_context((select conv from k), (select usr from u)) ->> 'reason') = 'deja_repondu', 'pas de double réponse');
reset role;

-- Avis : « non » → transmis aux conseillers (hors ligne).
select tests.login((select usr from u));
select tests.ok((select ask_feedback from public.chat_messages where id = (select bot from k)), 'le bot demande un avis');
select public.chat_feedback((select bot from k), false);
select tests.ok((select status = 'attente' from public.chat_conversations where id = (select conv from k)), 'non satisfait : en attente d''un conseiller');
select tests.ok((select body like 'Tous nos conseillers sont hors ligne%' from public.chat_messages where conversation_id = (select conv from k) and sender = 'systeme'), 'message hors ligne');
select tests.logout();
select tests.ok((select count(*) = 1 from public.notifications where user_id = (select adv from u) and category = 'assistance'), 'conseiller notifié');

-- Conseiller : en ligne, répond, ferme.
select tests.login((select adv from u));
select tests.ok((public.chat_set_available(true) ->> 'online')::boolean, 'conseiller en ligne');
select tests.ok((select count(*) = 1 from public.chat_inbox() where unread), 'conversation non lue dans la boîte');
select public.chat_reply((select conv from k), 'Bonjour, je regarde votre contrat.');
select tests.ok((select status = 'conseiller' and assigned_to = (select adv from u) from public.chat_conversations where id = (select conv from k)), 'réponse : prise en charge automatique');
select tests.throws($$select public.chat_admin_set(false, null)$$, 'désactivation réservée à l''administrateur', '42501');
select tests.logout();
select tests.ok((select count(*) = 1 from public.notifications where user_id = (select usr from u) and category = 'assistance'), 'personne notifiée de la réponse');

-- Personne déconnectée puis revenue : la conversation est toujours là ; elle la termine.
select tests.login((select usr from u));
select tests.ok((select count(*) = 1 from public.chat_conversations where status <> 'clos'), 'conversation conservée');
select public.chat_close((select conv from k));
select tests.ok((select status = 'clos' and closed_by_name is not null from public.chat_conversations where id = (select conv from k)), 'conversation terminée');
update k set conv2 = (public.chat_send('Nouvelle question') ->> 'conversation')::uuid;
select tests.ok((select conv2 <> conv from k), 'nouvelle conversation après clôture');
select tests.logout();

-- Historique : transcription consultable par le conseiller.
select tests.login((select adv from u));
select tests.ok((select messages >= 5 from public.chat_inbox(true) where id = (select conv from k)), 'transcription dans l''historique');
select public.chat_close((select conv2 from k));
select tests.ok((select status = 'clos' from public.chat_conversations where id = (select conv2 from k)), 'le conseiller peut terminer');
select tests.logout();

-- Administration : retirer la bulle.
select tests.login((select adm from u));
select public.chat_admin_set(false, false);
select tests.ok(not (public.chat_public_config() ->> 'enabled')::boolean, 'bulle retirée');
select tests.ok((select count(*) = 1 from public.chat_bot_status() where error = 'HTTP 429 : quota'), 'suivi : erreur de l''IA visible');
select tests.ok(public.chat_faq_save(null, 'Question test ?', 'test', 'Réponse.', '/aide', true) is not null, 'réponse automatique ajoutée');
select tests.throws($$select public.chat_faq_save(null, 'Question ?', '', 'Réponse.', 'http://x', true)$$, 'lien interne seulement', '22023');
select tests.login((select usr from u));
select tests.throws($$select public.chat_send('Bonjour')$$, 'assistance désactivée', '42501');
select tests.logout();
