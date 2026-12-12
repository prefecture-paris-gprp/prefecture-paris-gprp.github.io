-- Rédaction des fiches de poste par IA : droits, contexte, limite horaire
create temp table u as select tests.create_user('Recruteur', '100000000000000091') as boss, tests.create_user('Agent', '100000000000000092') as agent;
grant select on u to authenticated;
select tests.approve((select boss from u), array['rh.recruit']);
select tests.approve((select agent from u), array['rh.read']);
insert into public.services(code, name, description) values ('t77', 'Service test 77', 'Garde des bâtiments');

select tests.login((select agent from u));
select tests.throws($$select public.recrutement_ai_begin(null)$$, 'sans droit de recrutement : refusé', '42501');
select tests.logout();

select tests.login((select boss from u));
select tests.ok((public.recrutement_ai_begin((select id from public.services where code = 't77')) -> 'service' ->> 'description') = 'Garde des bâtiments', 'service transmis à l''IA');
select tests.ok(public.recrutement_ai_begin(null) -> 'service' = 'null'::jsonb, 'sans service : null');
select tests.ok(jsonb_typeof(public.recrutement_ai_begin(null) -> 'services') = 'array', 'liste des services transmise');
select public.recrutement_ai_begin(null) from generate_series(1, 27);
select tests.throws($$select public.recrutement_ai_begin(null)$$, 'limite de 30 par heure', '54000');
select tests.throws($$select count(*) from public.recrutement_ai_log$$, 'journal non lisible', '42501');
select tests.logout();
select tests.ok((select count(*) from public.recrutement_ai_log where user_id = (select boss from u)) = 30, 'demandes journalisées');

-- Analyse d'une candidature
create temp table c(app uuid);
grant all on c to authenticated;
select tests.login((select agent from u));
insert into c select public.application_submit(null, 'Jean, Paul', 'Candidat', '1995-01-01', '0600000000', 'Je souhaite rejoindre la Préfecture.', 'Agent de sécurité', 'Le soir');
select tests.logout();
select tests.login((select boss from u));
select tests.throws($$select public.recrutement_ai_candidature((select app from c))$$, 'limite horaire partagée avec la rédaction des fiches', '54000');
select tests.logout();
delete from public.recrutement_ai_log;
select tests.login((select boss from u));
select tests.ok((select (r -> 'candidat' ->> 'prenom') = 'Jean' and (r -> 'candidat' ->> 'age')::int >= 30 and not (r::text like '%0600000000%') and r -> 'poste' = 'null'::jsonb
  from public.recrutement_ai_candidature((select app from c)) r), 'candidature transmise sans téléphone ni Discord');
select tests.logout();
select tests.login((select agent from u));
select tests.throws($$select public.recrutement_ai_candidature((select app from c))$$, 'sans droit de recrutement : refusé', '42501');
select tests.logout();
