-- Recherche globale : résultats limités à ce que chaque compte peut voir
create temp table u as select tests.create_user('Chef RH', '100000000000000101') as rh, tests.create_user('Agent Simple', '400000000000000101') as simple,
  tests.create_user('Citoyen', '500000000000000101') as citizen;
grant select on u to authenticated, anon;
select tests.approve((select rh from u), array['rh.read', 'rh.write', 'citizens.publish']);
select tests.approve((select simple from u), array[]::text[]);
insert into public.companies(code, name, activity) values ('ENT-ECLAIR', 'Garage Éclair', 'Mécanique');

select tests.login((select rh from u));
select public.rh_agent_save(null, '{"last_name":"Bérénice","first_name":"Zoé","discord_id":"400000000000000102"}', false, null);
select public.citizen_post_save(null, '{"kind":"arrete","title":"Fermeture du pont Éclair","body":"Article 1"}', true);
select tests.ok(exists (select 1 from public.global_search('zoe berenice') where kind = 'agent' and link like '/rh/agents/%'), 'agent trouvé sans accents ni majuscules');
select tests.ok(exists (select 1 from public.global_search('BÉRÉ') where kind = 'agent'), 'recherche partielle avec accents');
select tests.ok(not exists (select 1 from public.global_search('éclair') where kind = 'entreprise'), 'entreprise invisible sans droit finances');
select tests.ok(exists (select 1 from public.global_search('éclair') where kind = 'citoyen' and title ~ '^[0-9]{4}-'), 'arrêté trouvé');
select tests.ok((select count(*) from public.global_search('z')) = 0, 'au moins 2 caractères');
select tests.ok((select count(*) from public.global_search('%%')) = 0, 'jokers neutralisés');
select tests.logout();

select tests.login((select simple from u));
select tests.ok(not exists (select 1 from public.global_search('berenice') where kind = 'agent'), 'agent invisible sans droit RH');
select tests.logout();

select tests.login((select citizen from u));
select tests.ok((select array_agg(distinct kind) from public.global_search('eclair')) = array['citoyen'], 'compte citoyen : publications seulement');
select tests.logout();

set role anon;
select tests.ok((select count(*) from public.global_search('pont')) = 1, 'sans connexion : publications citoyennes');
select tests.ok(not exists (select 1 from public.global_search('berenice')), 'sans connexion : rien d''interne');
reset role;

-- Toutes les sections s'exécutent sans erreur pour un compte qui a tous les droits
insert into public.user_permissions(user_id, permission_code) select (select rh from u), code from public.permissions on conflict do nothing;
select tests.login((select rh from u));
select tests.ok((select count(*) from public.global_search('ec')) >= 2, 'toutes les sections s''exécutent (droits complets)');
select tests.ok(exists (select 1 from public.global_search('eclair') where kind = 'entreprise' and link like '/entreprise/%'), 'entreprise trouvée avec droits finances');
select tests.ok(exists (select 1 from public.global_search('chef') where kind = 'compte'), 'comptes trouvés avec admin.users');
select tests.logout();
