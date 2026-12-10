-- Suivi des relances et mises en demeure (Finances publiques).
delete from public.tax_rule_versions;
insert into public.tax_rule_versions(version, params, reason, source) values (1,
  '{"baremeIS":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCot":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCotBase":"individuel",
    "majoration":10,"majorationOffice":40,"delaiMiseEnDemeureJours":3,"delaiJours":2,"exoActive":false,"exoIS":85,"exoCot":35,"exoPeriodes":3,
    "exoDegressif":true,"debutSuivi":"2000-S01","rappelEcheance":{"actif":true}}', 'test', 'import');
create temp table u as select tests.create_user('Fisc', '100000000000000081') as fisc, tests.create_user('Lecteur', '100000000000000082') as lect,
  tests.create_user('Agent', '100000000000000083') as agent;
grant select on u to authenticated;
select tests.approve((select fisc from u), array['companies.manage', 'finance.declarations', 'companies.sanctions']);
select tests.approve((select lect from u), array['finance.read']);
select tests.approve((select agent from u), array['rh.read']);
create temp table c(id uuid, p text, q text); grant all on c to authenticated, service_role;
-- Entreprise qui démarre la semaine d'avant l'avant-dernière (S-3 par rapport à maintenant).
insert into c(p) select private.period_add(private.period_of(now()), -2);
update c set q = private.period_add(p, 1);
select tests.login((select fisc from u));
update c set id = public.company_create('Garage', null, '500000000000000081', 'Patron', 'aucune', (select p from c), 't');
select tests.logout();

-- Avis de retard (date limite de p), relance (+4 j), mise en demeure (date limite de q)
set role service_role;
select public.fiscal_tick(private.period_deadline((select p from c), 2) + interval '5 minutes');
select public.fiscal_tick(private.period_deadline((select p from c), 2) + interval '4 days 5 minutes');
select public.fiscal_tick(private.period_deadline((select q from c), 2) + interval '5 minutes');
reset role;

select tests.login((select agent from u));
select tests.throws($$select public.recovery_tracking()$$, 'sans permission Finances : refusé', '42501');
select tests.logout();
select tests.login((select lect from u));
create temp table r as select x from jsonb_array_elements(public.recovery_tracking() -> 'rows') x;
select tests.ok(not (public.recovery_tracking() ->> 'canClose')::boolean, 'lecteur : pas de fermeture');
select tests.logout();
grant select on r to authenticated;
select tests.ok((select count(*) from r where x ->> 'semaine' = (select p from c)) = 1, 'la semaine en défaut est suivie');
select tests.ok((select x ->> 'retardLe' is not null and x ->> 'relanceLe' is not null and x ->> 'miseEnDemeureLe' is not null and x ->> 'regularisationAvant' is not null
  from r where x ->> 'semaine' = (select p from c)), 'étapes datées : retard, relance, mise en demeure, régularisation');
select tests.ok((select x ->> 'etape' from r where x ->> 'semaine' = (select p from c)) in ('mise_en_demeure', 'delai_depasse'), 'étape : mise en demeure');
select tests.ok((select x ->> 'etape' from r where x ->> 'semaine' = (select q from c)) = 'retard', 'semaine suivante : avis de retard');

-- Fermeture administrative (rôle habilité)
select tests.login((select fisc from u));
select tests.ok((public.recovery_tracking() ->> 'canClose')::boolean, 'habilité : fermeture possible');
select public.sanction_create((select id from c), 'fermeture', 'Défaut de déclaration malgré mise en demeure', null, 'Finances publiques', null, null, null);
select tests.ok((select bool_and(x ->> 'etape' = 'fermee') from jsonb_array_elements(public.recovery_tracking() -> 'rows') x), 'après fermeture : étape « fermeture »');
select tests.logout();
select tests.login((select lect from u));
select tests.throws($$select public.sanction_create((select id from c), 'fermeture', 'x', null, null, null, null, null)$$, 'fermeture réservée aux rôles habilités', '42501');
select tests.logout();
