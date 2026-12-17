-- Associations : bureau, registre des membres, journal des opérations, licences
create temp table u as select tests.create_user('Agent asso', '100000000000000101') as mgr, tests.create_user('Présidente', '100000000000000102') as pres,
  tests.create_user('Trésorier', '100000000000000103') as treso, tests.create_user('Secrétaire', '100000000000000104') as secr,
  tests.create_user('Inconnu', '100000000000000105') as other, tests.create_user('Instructeur', '100000000000000106') as lic;
grant select on u to authenticated;
select tests.approve((select mgr from u), array['associations.manage']);
select tests.approve((select lic from u), array['licences.manage']);
create temp table k(name text primary key, id uuid); grant all on k to authenticated;

-- Création par la Préfecture
select tests.login((select other from u));
select tests.throws($$select public.association_create('Les Amis', null, null, null, null)$$, 'sans droit : création refusée', '42501');
select tests.logout();
select tests.login((select mgr from u));
insert into k select 'a', public.association_create('Les Amis du Port', 'Animation du quartier', '12 quai Nord', '100000000000000102', 'Alice PRÉSIDENTE');
select tests.throws($$select public.association_create('les amis du port', null, null, null, null)$$, 'nom en double refusé', '23505');
select tests.ok((select code like 'AS-%' and status = 'active' from public.associations where id = (select id from k where name = 'a')), 'association créée avec code');
select tests.ok((select role = 'president' from public.association_access where association_id = (select id from k where name = 'a') and revoked_at is null), 'présidente désignée');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 100, now(), 'Don', 'Jean DUPONT', null, null, '555-0199')$$, 'la Préfecture ne tient pas les comptes', '42501');
select tests.logout();

-- Bureau : la présidente (compte en attente) accède et compose son bureau
select tests.login((select pres from u));
select tests.ok((select count(*) from public.my_associations()) = 1, 'mes associations : visible pour la présidente en attente');
select tests.ok(public.association_access_grant((select id from k where name = 'a'), '100000000000000103', 'Tom TRÉSORIER', 'tresorier') is not null, 'trésorier désigné par la présidente');
select tests.ok(public.association_access_grant((select id from k where name = 'a'), '100000000000000104', 'Sara SECRÉTAIRE', 'secretaire') is not null, 'secrétaire désignée');
select tests.throws($$select public.association_access_grant((select id from k where name = 'a'), '100000000000000105', 'X', 'president')$$, 'la présidente ne désigne pas de président', '42501');
select tests.throws($$select public.association_access_grant((select id from k where name = 'a'), 'pseudo', 'X', 'membre')$$, 'Discord invalide', '22023');
select public.association_update((select id from k where name = 'a'), 'Les Amis du Port', 'Animation et entraide', '12 quai Nord');
select tests.logout();

-- Registre : la secrétaire, pas le trésorier
select tests.login((select treso from u));
select tests.throws($$select public.association_member_save(null, (select id from k where name = 'a'), 'Bob', null, 'Membre', now(), null, '555-0101')$$, 'le trésorier ne tient pas le registre', '42501');
select tests.logout();
select tests.login((select secr from u));
insert into k select 'm1', public.association_member_save(null, (select id from k where name = 'a'), 'Bob MEMBRE', null, 'Membre', now() - interval '3 days', null, '555-0102');
insert into k select 'm2', public.association_member_save(null, (select id from k where name = 'a'), 'Chloé MEMBRE', '100000000000000199', 'Membre du bureau', now() - interval '1 day', null, '555 0103');
select tests.ok((select array_agg(numero order by numero) = array[1, 2] from public.association_members where association_id = (select id from k where name = 'a')), 'numéros d''ordre successifs');
select tests.throws($$select public.association_member_save(null, (select id from k where name = 'a'), 'Futur', null, 'Membre', now() + interval '1 day', null, '555-0104')$$, 'adhésion future refusée', '22023');
select tests.throws($$select public.association_member_save(null, (select id from k where name = 'a'), 'Sans Téléphone', null, 'Membre', now(), null, null)$$, 'membre : téléphone obligatoire', '22023');
select tests.ok((select phone = '555-0102' from public.association_members where id = (select id from k where name = 'm1')), 'membre : téléphone enregistré');
select tests.throws($$select public.association_member_leave((select id from k where name = 'm2'), now(), '')$$, 'sortie sans motif refusée', '22023');
select public.association_member_leave((select id from k where name = 'm2'), now(), 'Démission');
delete from public.association_members where id = (select id from k where name = 'm2');
select tests.ok((select count(*) from public.association_members) = 2, 'suppression du registre sans effet pour le bureau');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 100, now(), 'Don', 'Jean DUPONT', null, null, '555-0199')$$, 'la secrétaire ne tient pas les comptes', '42501');
select tests.logout();

-- Journal : le trésorier
select tests.login((select treso from u));
insert into k select 'e1', public.association_entry_add((select id from k where name = 'a'), 'cotisation', 500, greatest(now() - interval '2 hours', (date_trunc('week', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris')), 'Cotisation annuelle', null, (select id from k where name = 'm1'), null, null);
insert into k select 'e2', public.association_entry_add((select id from k where name = 'a'), 'don', 10000, greatest(now() - interval '1 hour', (date_trunc('week', now() at time zone 'Europe/Paris') at time zone 'Europe/Paris') + interval '1 second'), 'Don pour la fête', 'Paul GARAGISTE', null, null, '555-0300');
insert into k select 'e3', public.association_entry_add((select id from k where name = 'a'), 'depense', 3000, now(), 'Achat de matériel', 'Marc FOURNIER', null, 'Ticket 42', '555-0200');
select tests.ok((select counterparty = 'Bob MEMBRE' and ref like 'AO-%' and created_by_name is not null and created_at is not null
  from public.association_entries where id = (select id from k where name = 'e1')), 'cotisation : membre, référence, auteur et horodatage');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'cotisation', 500, now(), 'Cotisation', null, null, null, null)$$, 'cotisation sans membre refusée', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 0, now(), 'Don', null, null, null, null)$$, 'montant nul refusé', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, now() + interval '1 day', 'Don', null, null, null, null)$$, 'opération future refusée', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'vol', 10, now(), 'X', null, null, null, null)$$, 'type inconnu refusé', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, now(), 'Don', 'Garage', null, null, '555-0301')$$, 'non inscrit : nom et prénom exigés', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, now(), 'Don', 'Paul GARAGISTE', null, null, null)$$, 'non inscrit : téléphone exigé', '22023');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, now(), 'Don', 'Paul GARAGISTE', null, null, 'abc')$$, 'téléphone invalide refusé', '22023');
select tests.ok((select counterparty = 'Bob MEMBRE' and counterparty_phone = '555-0102' from public.association_entries where id = (select id from k where name = 'e1')), 'membre inscrit : nom et téléphone repris du registre');
select tests.ok((select counterparty_phone = '555-0300' from public.association_entries where id = (select id from k where name = 'e2')), 'non inscrit : téléphone enregistré');
update public.association_entries set amount = 1 where id = (select id from k where name = 'e2');
delete from public.association_entries where id = (select id from k where name = 'e2');
select tests.ok((select amount = 10000 from public.association_entries where id = (select id from k where name = 'e2')), 'modification ou suppression directe sans effet');
select tests.throws($$select public.association_entry_cancel((select id from k where name = 'e3'), ' ')$$, 'annulation sans motif refusée', '22023');
select public.association_entry_cancel((select id from k where name = 'e3'), 'Saisie en double');
select tests.ok((select cancelled_at is not null and cancel_reason = 'Saisie en double' and amount = 3000 from public.association_entries where id = (select id from k where name = 'e3')), 'opération annulée, trace conservée');
select tests.throws($$select public.association_entry_cancel((select id from k where name = 'e3'), 'Encore')$$, 'double annulation refusée', '22023');
select tests.logout();
-- Même le superutilisateur ne modifie, supprime ni réécrit une opération ou le registre
select tests.throws($$update public.association_entries set amount = 1 where id = (select id from k where name = 'e2')$$, 'trigger : modification impossible');
select tests.throws($$delete from public.association_entries where id = (select id from k where name = 'e2')$$, 'trigger : suppression impossible');
select tests.throws($$delete from public.association_members where id = (select id from k where name = 'm2')$$, 'trigger : registre conservé');
select tests.throws($$update public.association_entries set cancel_reason = 'Autre' where id = (select id from k where name = 'e3')$$, 'opération annulée figée');

-- Visibilité
select tests.login((select other from u));
select tests.ok((select count(*) from public.associations) = 0 and (select count(*) from public.association_entries) = 0
  and (select count(*) from public.association_members) = 0, 'un inconnu ne voit rien');
select tests.throws($$select public.association_access_grant((select id from k where name = 'a'), '100000000000000105', 'X', 'membre')$$, 'un inconnu ne gère pas le bureau', '42501');
select tests.logout();
select tests.login((select mgr from u));
select tests.ok((select count(*) from public.association_entries) = 3 and (select count(*) from public.association_members) = 2, 'la Préfecture consulte registre et comptes');
select tests.logout();

-- Licences : type ouvert aux associations
select tests.login((select lic from u));
insert into k select 't1', public.licence_type_save(null, 'Autorisation de manifestation', null, null, 1, null, false, true, true);
insert into k select 't2', public.licence_type_save(null, 'Débit de boissons', null, null, 12, null, true, true, null);
select tests.ok((select for_associations from public.licence_types where id = (select id from k where name = 't1'))
  and not (select for_associations from public.licence_types where id = (select id from k where name = 't2')), 'types : ouverture aux associations');
select tests.ok(public.licence_type_save((select id from k where name = 't1'), 'Autorisation de manifestation', 'Fête, défilé', null, 1, null, false, true, null) is not null, 'type modifié');
select tests.ok((select for_associations from public.licence_types where id = (select id from k where name = 't1')), 'modification sans le paramètre : ouverture conservée');
select tests.logout();

select tests.login((select secr from u));
insert into k select 'r1', public.licence_request_submit((select id from k where name = 't1'), null, 'Fête du port le 20/12', '[]', (select id from k where name = 'a'));
select tests.throws($$select public.licence_request_submit((select id from k where name = 't2'), null, 'Buvette', '[]', (select id from k where name = 'a'))$$, 'type réservé aux entreprises refusé', '22023');
select tests.ok((select association_id = (select id from k where name = 'a') and company_id is null from public.licence_requests where id = (select id from k where name = 'r1')), 'demande rattachée à l''association');
select tests.logout();
select tests.login((select treso from u));
select tests.ok((select count(*) from public.licence_requests where id = (select id from k where name = 'r1')) = 1, 'tout le bureau suit la demande');
select tests.logout();
select tests.login((select other from u));
select tests.throws($$select public.licence_request_submit((select id from k where name = 't1'), null, 'X', '[]', (select id from k where name = 'a'))$$, 'hors bureau : refusé', '42501');
select tests.ok((select count(*) from public.licence_requests) = 0, 'un inconnu ne voit pas la demande');
select tests.logout();
select tests.login((select lic from u));
select tests.ok((select count(*) from public.associations) = 1, 'l''instructeur voit le nom de l''association');
select tests.logout();

-- Statut : suspendue → écritures bloquées
select tests.login((select mgr from u));
select tests.throws($$select public.association_set_status((select id from k where name = 'a'), 'suspendue', '')$$, 'suspension sans motif refusée', '22023');
select public.association_set_status((select id from k where name = 'a'), 'suspendue', 'Contrôle en cours');
select tests.logout();
select tests.login((select treso from u));
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, now(), 'Don', 'Jean DUPONT', null, null, '555-0199')$$, 'association suspendue : écriture bloquée', '22023');
select tests.ok((select count(*) from public.association_entries) = 3, 'consultation toujours possible');
select tests.logout();

-- Retrait d'accès
select tests.login((select mgr from u));
select public.association_set_status((select id from k where name = 'a'), 'active', null);
select tests.logout();
select tests.login((select pres from u));
select tests.throws($$select public.association_access_revoke((select id from public.association_access where discord_id = '100000000000000102' and revoked_at is null), 'Départ')$$,
  'la présidente ne se retire pas elle-même', '42501');
select public.association_access_revoke((select id from public.association_access where discord_id = '100000000000000103' and revoked_at is null), 'Fin de mandat');
select tests.logout();
select tests.login((select treso from u));
select tests.ok((select count(*) from public.my_associations()) = 0 and (select count(*) from public.association_entries) = 0, 'accès retiré : plus rien de visible');
select tests.logout();

-- « Voir en tant que » : associations et personnes de leur bureau
create temp table va as select tests.create_user('Admin aperçu', '100000000000000109') as id;
grant select on va to authenticated;
select tests.approve((select id from va), array['admin.view_as']);
select tests.login((select id from va));
select tests.ok((select e ->> 'code' like 'AS-%' and (select count(*) from jsonb_array_elements(e -> 'members') m where m ->> 'role' = 'president' and m ->> 'profile_id' = (select pres from u)::text) = 1
  from jsonb_array_elements(public.view_as_targets() -> 'associations') e where e ->> 'id' = (select id from k where name = 'a')::text),
  'aperçu : association listée avec sa présidente');
select tests.ok((select (e -> 'associations') ? 'Les Amis du Port' from jsonb_array_elements(public.view_as_targets() -> 'people') e where e ->> 'id' = (select pres from u)::text),
  'aperçu : association indiquée sur la fiche de la personne');
select tests.logout();
