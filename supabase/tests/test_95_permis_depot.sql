-- Dépôt de permis dans la boîte aux lettres : rôles Discord autorisés, déclaration, récupération, traitement
create temp table u95 as select tests.create_user('Dec Permis', '100000000000000195') as dec, tests.create_user('Policier Depot', '700000000000000195') as cop,
  tests.create_user('Sans Role', '700000000000000295') as norole, tests.create_user('Nouveau Policier', '700000000000000395') as newcop;
grant select on u95 to authenticated, service_role;
select tests.approve((select dec from u95), array['permis.read', 'permis.decide']);
select tests.approve((select cop from u95), array[]::text[]);
select tests.approve((select norole from u95), array[]::text[]);
update public.profiles set access_kind = 'service' where id = (select newcop from u95);
create temp table k95(d1 uuid, d2 uuid); grant all on k95 to authenticated; insert into k95 default values;

select tests.login((select dec from u95));
select tests.throws($$select public.permis_depot_config_save('123456789012', array['abc'])$$, 'rôle invalide refusé', '22023');
select public.permis_depot_config_save('123456789012', array['990000000000000195', '990000000000000295']);
select tests.ok(jsonb_array_length(public.permis_depot_config() -> 'role_ids') = 2, 'deux rôles autorisés configurés');
select tests.ok((public.permis_depot_config() ->> 'guild_id') = '123456789012', 'serveur des dépôts enregistré');
select tests.logout();
select tests.login((select norole from u95));
select tests.throws($$select public.permis_depot_config_save('1234567', null)$$, 'configuration réservée', '42501');
select tests.logout();

set local role service_role;
select public.discord_roles_store((select cop from u95), '700000000000000195', array['990000000000000295']);
select public.discord_roles_store((select norole from u95), '700000000000000295', array['990000000000000999']);
select public.discord_roles_store((select newcop from u95), '700000000000000395', array['990000000000000195']);
reset role;
select tests.ok((select status = 'approved' and company_name = 'Dépôt de permis' from public.profiles where id = (select newcop from u95)), 'rôle autorisé : compte « service public » approuvé automatiquement');

select tests.login((select norole from u95));
select tests.ok(not public.permis_depot_me(), 'sans rôle autorisé : pas de dépôt');
select tests.throws($$select public.permis_depot_create('{"motif":"trouve","holder_name":"Jean TEST"}')$$, 'sans rôle autorisé : refusé', '42501');
select tests.logout();

select tests.login((select cop from u95));
select tests.ok(public.permis_depot_me(), 'rôle autorisé : dépôt possible');
select tests.throws($$select public.permis_depot_create('{"motif":"retention","holder_name":"Jean TEST"}')$$, 'rétention : motif obligatoire', '22023');
select tests.throws($$select public.permis_depot_create('{"holder_name":"Jean TEST"}')$$, 'motif du dépôt obligatoire', '22023');
update k95 set d1 = public.permis_depot_create('{"motif":"trouve","holder_name":"Jean TEST","place":"Parking Legion"}'),
  d2 = public.permis_depot_create('{"motif":"retention","holder_name":"Paul TEST","infraction":"alcool","facts":"Alcoolémie 1,2 g/l au contrôle"}');
select tests.ok((select count(*) from public.permis_retentions) = 2, 'le déclarant voit ses dépôts');
select tests.ok((select origin = 'boite' and depot_motif = 'retention' and status = 'en_attente' and infraction = 'alcool' and officer is not null
  from public.permis_retentions where id = (select d2 from k95)), 'dépôt pour rétention en attente, avec motif');
select tests.ok((select depot_motif = 'trouve' and facts = 'Permis trouvé' from public.permis_retentions where id = (select d1 from k95)), 'dépôt d''un permis trouvé');
select tests.throws($$select public.permis_depot_receive((select d1 from k95), 'A1')$$, 'le déclarant ne marque pas la récupération', '42501');
select tests.throws($$select public.permis_retention_decide((select d2 from k95), 'annulee', 'Test')$$, 'le déclarant ne traite pas', '42501');
select tests.logout();

select tests.login((select norole from u95));
select tests.ok((select count(*) from public.permis_retentions) = 0, 'les autres ne voient pas les dépôts');
select tests.logout();

select tests.login((select dec from u95));
select public.permis_depot_receive((select d2 from k95), 'Casier B3');
select tests.ok((select received_at is not null and locker = 'Casier B3' from public.permis_retentions where id = (select d2 from k95)), 'récupéré dans la boîte, rangé au casier');
select tests.throws($$select public.permis_depot_receive((select d2 from k95), null)$$, 'déjà récupéré', '22023');
select public.permis_retention_decide((select d2 from k95), 'suspension', 'Alcoolémie délictuelle', 7, 'jours');
select public.permis_retention_decide((select d1 from k95), 'annulee', 'Rendu au titulaire');
select tests.ok((select count(*) from public.permis_retentions where status = 'traitee' and origin = 'boite') = 2, 'dépôts traités comme des rétentions');
select tests.logout();
set local role service_role;
select tests.ok('123456789012' = any(public.discord_roles_guilds()), 'le serveur des dépôts est lu à la connexion');
reset role;

-- Approbation par rôle sans demande d'accès, puis demande complémentaire
create temp table u95b as select tests.create_user('Role Seul', '700000000000000495') as solo;
grant select on u95b to authenticated, service_role;
select tests.ok((select status = 'pending' and requested_at is null from public.profiles where id = (select solo from u95b)), 'nouveau compte en attente, sans demande');
set local role service_role;
select public.discord_roles_store((select solo from u95b), '700000000000000495', array['990000000000000195']);
reset role;
select tests.ok((select status = 'approved' and approved_by_role and access_kind = 'service' and company_name = 'Dépôt de permis' from public.profiles where id = (select solo from u95b)),
  'rôle Discord seul : approuvé sans demande d''accès');
select tests.login((select solo from u95b));
select tests.ok(public.permis_depot_me(), 'rôle Discord seul : dépôt possible');
select public.request_access('Jean', 'Solo', 'prefecture', null, 'Je voudrais rejoindre la Préfecture');
select tests.ok((select status = 'approved' and access_kind = 'service' and extra_kind = 'prefecture' and extra_requested_at is not null and rp_name = 'Jean SOLO'
  from public.profiles where id = (select solo from u95b)), 'demande complémentaire enregistrée, accès actuel inchangé');
select tests.ok(not private.is_prefecture_staff(auth.uid()), 'la demande Préfecture ne donne pas l''accès Préfecture d''office');
select tests.logout();

-- Identité des comptes approuvés par rôle
select tests.login((select solo from u95b));
select tests.throws($$select public.role_identity_save('Jean', 'Solo', '')$$, 'grade obligatoire', '22023');
select public.role_identity_save('jean', 'solo', 'Brigadier-chef');
select tests.ok((select rp_name = 'Jean SOLO' and external_grade = 'Brigadier-chef' from public.profiles where id = (select solo from u95b)), 'prénom, nom et grade enregistrés');
update k95 set d1 = public.permis_depot_create('{"motif":"trouve","holder_name":"Marc TEST"}');
select tests.ok((select officer = 'Brigadier-chef Jean SOLO' and service = 'Dépôt de permis' from public.permis_retentions where id = (select d1 from k95)), 'le grade accompagne le nom sur le dépôt');
select tests.logout();
select tests.login((select cop from u95));
select tests.throws($$select public.role_identity_save('A', 'B', 'Gardien')$$, 'réservé aux comptes approuvés par rôle', '42501');
select tests.logout();

-- Retrait du rôle Discord
set local role service_role;
select public.discord_roles_store((select solo from u95b), '700000000000000495', array[]::text[]);
reset role;
select tests.ok((select status = 'pending' and not approved_by_role and requested_at is null and rp_name = 'Jean SOLO' from public.profiles where id = (select solo from u95b)),
  'rôle retiré : retour à la demande d''accès (identité conservée)');
select tests.login((select solo from u95b));
select tests.ok(not public.permis_depot_me(), 'rôle retiré : plus de dépôt');
select tests.logout();
set local role service_role;
select public.discord_roles_store((select solo from u95b), '700000000000000495', array['990000000000000195']);
reset role;
select tests.ok((select status = 'approved' and approved_by_role from public.profiles where id = (select solo from u95b)), 'rôle rendu : de nouveau approuvé');
-- Un compte qui a reçu un autre accès n'est pas remis en attente
select tests.approve((select solo from u95b), array['permis.read']);
set local role service_role;
select public.discord_roles_store((select solo from u95b), '700000000000000495', array[]::text[]);
reset role;
select tests.ok((select status = 'approved' from public.profiles where id = (select solo from u95b)), 'autre accès reçu : reste approuvé sans le rôle');

-- Suspensions en cours visibles par les forces de l'ordre
select tests.login((select cop from u95));
select tests.ok((select count(*) from public.permis_suspensions_en_cours() where id = (select d2 from k95)) = 1, 'forces de l''ordre : suspension en cours visible avec son motif');
select tests.ok((select motif = 'Alcoolémie délictuelle' from public.permis_suspensions_en_cours() where id = (select d2 from k95)), 'motif de la suspension affiché');
select tests.ok((select count(*) from public.permis_suspensions_en_cours() s join public.permis_retentions r using (id) where r.decision = 'annulee') = 0, 'rétention annulée non listée');
select tests.logout();
select tests.login((select dec from u95));
select public.permis_suspension_lift((select d2 from k95), 'Fin');
select tests.logout();
select tests.login((select cop from u95));
select tests.ok((select count(*) from public.permis_suspensions_en_cours()) = 0, 'suspension levée ou finie : plus listée');
select tests.ok((select count(*) from public.permis_retentions where id = (select d2 from k95) and lifted_at is not null) = 1, 'l''auteur voit toujours ses dépôts levés ou finis');
select tests.logout();
select tests.login((select norole from u95));
select tests.throws($$select * from public.permis_suspensions_en_cours()$$, 'sans rôle : pas de liste', '42501');
select tests.logout();
