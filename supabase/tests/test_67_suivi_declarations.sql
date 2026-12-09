-- Suivi des déclarations (Finances publiques).
create temp table u as select
  tests.create_user('Admin', '100000000000000001') as admin,
  tests.create_user('Fisc', '100000000000000002') as fisc,
  tests.create_user('Agent', '100000000000000003') as agent;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage']);
select tests.approve((select fisc from u), array['finance.read']);
select tests.approve((select agent from u), array['calendar.read']);

-- Semaine échue et semaine dont l'échéance n'est pas passée.
create temp table p as select private.period_add(private.period_of(now()), -4) as old, private.period_add(private.period_of(now()), 2) as fut;
grant select on p to authenticated;

create temp table c(a uuid, b uuid, z uuid);
grant all on c to authenticated;
select tests.login((select admin from u));
insert into c(a) select public.company_create('Alpha', 'Test', '500000000000000001', 'Patron A', 'aucune', private.period_add(private.period_of(now()), -10), 'test');
update c set b = public.company_create('Bravo', 'Test', '500000000000000002', 'Patron B', 'aucune', private.period_add(private.period_of(now()), -10), 'test');
update c set z = public.company_create('Zulu', 'Test', '500000000000000003', 'Patron Z', 'aucune', private.period_add(private.period_of(now()), 1), 'test');
select tests.logout();
insert into public.company_period_waivers(company_id, period, reason) values ((select b from c), (select old from p), 'fermeture');

select tests.login((select agent from u));
select tests.throws($$select public.declaration_tracking(null)$$, 'réservé aux Finances publiques', '42501');
select tests.logout();

select tests.login((select fisc from u));
create temp table t as select x from jsonb_array_elements(public.declaration_tracking((select old from p)) -> 'rows') x;
select tests.ok((select x ->> 'statut' from t where x ->> 'nom' = 'Alpha') = 'en_retard', 'semaine échue sans déclaration : en retard');
select tests.ok((select x ->> 'statut' from t where x ->> 'nom' = 'Bravo') = 'dispensee', 'semaine dispensée');
select tests.ok((select x ->> 'statut' from t where x ->> 'nom' = 'Zulu') = 'non_concernee', 'activité pas encore commencée : non concernée');
select tests.ok((select jsonb_array_length(x -> 'manquantes') from t where x ->> 'nom' = 'Alpha') >= 1, 'semaines précédentes manquantes listées');
select tests.ok((select x ->> 'statut' from jsonb_array_elements(public.declaration_tracking((select fut from p)) -> 'rows') x where x ->> 'nom' = 'Alpha') = 'a_deposer',
  'échéance pas encore passée : à déposer');
select tests.throws($$select public.declaration_tracking('S49')$$, 'semaine invalide refusée', '22023');
select tests.logout();
