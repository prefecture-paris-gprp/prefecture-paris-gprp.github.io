-- Rédaction d'arrêtés par IA : droits, contexte, limite horaire
create temp table u as select tests.create_user('Redacteur', '100000000000000081') as boss, tests.create_user('Agent', '100000000000000082') as agent;
grant select on u to authenticated;
select tests.approve((select boss from u), array['citizens.publish']);
select tests.approve((select agent from u), array['rh.read']);

select tests.login((select agent from u));
select tests.throws($$select public.arrete_ai_begin()$$, 'sans droit de publication : refusé', '42501');
select tests.throws($$select public.arrete_ai_set_context('x')$$, 'contexte non modifiable sans droit', '42501');
select tests.logout();

select tests.login((select boss from u));
select tests.ok((public.arrete_ai_settings() ->> 'context') like '%Préfet de police%', 'contexte par défaut présent');
select public.arrete_ai_set_context('Serveur RP de test');
select tests.ok((public.arrete_ai_begin() ->> 'context') = 'Serveur RP de test', 'contexte modifié transmis à l''IA');
select tests.ok((public.arrete_ai_settings() ->> 'used')::int = 1, 'demande journalisée');
select tests.throws($$select public.arrete_ai_set_context(repeat('x', 8001))$$, 'contexte trop long refusé', '22023');
select public.arrete_ai_begin() from generate_series(1, 29);
select tests.throws($$select public.arrete_ai_begin()$$, 'limite de 30 par heure', '54000');
select tests.logout();
