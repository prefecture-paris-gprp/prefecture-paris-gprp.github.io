-- Radiations : demandes des services, discussion, décision, accès propres aux radiations
create temp table u94 as select tests.create_user('Pref Rad', '100000000000000194') as pref, tests.create_user('Chef Police', '700000000000000194') as chief,
  tests.create_user('Membre Police', '700000000000000294') as member, tests.create_user('Chef EMS', '700000000000000394') as ems,
  tests.create_user('Ajout Voir', '700000000000000494') as viewer, tests.create_user('Ajout Demander', '700000000000000594') as asker,
  tests.create_user('Curieux', '500000000000000194') as other;
grant select on u94 to authenticated, service_role;
select tests.approve((select pref from u94), array['radiations.manage']);
insert into public.budget_accounts(code, name, kind) values ('police-rad94', 'Police Rad', 'service'), ('ems-rad94', 'EMS Rad', 'service');
insert into public.budget_account_members(account_id, discord_id, name, role)
  select b.id, x.d, x.n, x.r from public.budget_accounts b join (values ('police-rad94', '700000000000000194', 'Chef Police', 'responsable'),
    ('police-rad94', '700000000000000294', 'Membre Police', 'membre'), ('ems-rad94', '700000000000000394', 'Chef EMS', 'responsable')) x(c, d, n, r) on x.c = b.code;
create temp table k94(pn uuid, ems uuid, r1 uuid, r2 uuid, m1 uuid, acc uuid); grant all on k94 to authenticated, service_role;
insert into k94(pn, ems) select (select id from public.budget_accounts where code = 'police-rad94'), (select id from public.budget_accounts where code = 'ems-rad94');

select tests.login((select other from u94));
select tests.ok(not private.radiation_can_read() and (select count(*) from public.radiation_requests) = 0, 'sans accès : rien de visible');
select tests.throws($$select public.radiation_create((select pn from k94), '{"target_name":"X Y","target_discord_id":"123456","type":"totale","reasons":"abc"}')$$, 'sans accès : pas de demande', '42501');
select tests.logout();

select tests.login((select member from u94));
select tests.ok(jsonb_array_length(public.radiation_me() -> 'accounts') = 1 and public.radiation_me() -> 'accounts' -> 0 ->> 'level' = 'demander', 'un membre du service peut demander');
select tests.throws($$select public.radiation_create((select ems from k94), '{"target_name":"X Y","target_discord_id":"123456","type":"totale","reasons":"abc"}')$$, 'pas au nom d''un autre service', '42501');
select tests.throws($$select public.radiation_create((select pn from k94), '{"target_name":"X Y","target_discord_id":"abc","type":"totale","reasons":"abc"}')$$, 'ID Discord en chiffres', '22023');
select tests.throws($$select public.radiation_create((select pn from k94), '{"target_name":"X Y","target_discord_id":"123456","type":"autre","reasons":"abc"}')$$, 'type inconnu', '22023');
select tests.throws($$select public.radiation_create((select pn from k94), '{"target_name":"X Y","target_discord_id":"123456","type":"fpe","reasons":"abc","links":["javascript:alert(1)"]}')$$, 'lien invalide refusé', '22023');
update k94 set r1 = public.radiation_create((select pn from k94), '{"target_name":"Tony MONTANA","target_discord_id":"998877665544","type":"fpe","reasons":"Abus de pouvoir répétés","links":["https://medal.tv/clip/abc"]}');
select tests.ok((select status = 'en_attente' and type = 'fpe' and requested_type = 'fpe' and links = array['https://medal.tv/clip/abc'] and ref like 'RAD-%'
  from public.radiation_requests where id = (select r1 from k94)), 'demande créée en attente, avec lien');
select tests.throws($$select public.radiation_decide((select r1 from k94), 'validee', null, null, null)$$, 'un service ne décide pas', '42501');
select tests.logout();

select tests.login((select ems from u94));
select tests.ok((select count(*) from public.radiation_requests) = 1, 'les autres services voient la demande');
update k94 set m1 = public.radiation_message_add((select r1 from k94), 'Nous avons aussi eu des soucis avec lui.');
select tests.ok((select author_account_id = (select ems from k94) and not author_prefecture from public.radiation_messages where id = (select m1 from k94)), 'un autre service répond, au nom de son service');
select tests.throws($$select public.radiation_cancel((select r1 from k94), 'x')$$, 'seul le service demandeur annule', '42501');
select tests.logout();

select tests.login((select pref from u94));
select public.radiation_request_info((select r1 from k94), 'Merci de fournir l''enregistrement complet.');
select tests.ok((select status from public.radiation_requests where id = (select r1 from k94)) = 'complement', 'complément demandé');
select tests.logout();

select tests.login((select chief from u94));
select public.radiation_message_add((select r1 from k94), 'Voici le lien vers la vidéo complète.');
select tests.ok((select status from public.radiation_requests where id = (select r1 from k94)) = 'en_attente', 'réponse du service demandeur : de nouveau en attente');
-- Accès supplémentaires
update k94 set acc = public.radiation_access_grant((select pn from k94), '700000000000000494', 'Ajout Voir', 'voir');
select public.radiation_access_grant((select pn from k94), '700000000000000594', 'Ajout Demander', 'demander');
select tests.ok((select count(*) from public.radiation_access where revoked_at is null) = 2, 'le responsable ajoute des accès aux radiations');
select tests.logout();
select tests.login((select member from u94));
select tests.throws($$select public.radiation_access_grant((select pn from k94), '700000000000000999', 'Autre', 'voir')$$, 'un simple membre n''ajoute pas d''accès', '42501');
select tests.ok((select count(*) from public.radiation_access) = 0, 'un simple membre ne voit pas la liste des accès');
select tests.logout();

select tests.login((select viewer from u94));
select tests.ok((select count(*) from public.radiation_requests) = 1, 'accès « voir » : lecture du registre');
select tests.throws($$select public.radiation_create((select pn from k94), '{"target_name":"A B","target_discord_id":"123456","type":"totale","reasons":"abc"}')$$, 'accès « voir » : pas de demande', '42501');
select tests.throws($$select public.radiation_message_add((select r1 from k94), 'test')$$, 'accès « voir » : pas de message', '42501');
select tests.logout();
select tests.login((select asker from u94));
update k94 set r2 = public.radiation_create((select pn from k94), '{"target_name":"Juan TEST","target_discord_id":"112233445566","type":"secours","reasons":"Comportement dangereux"}');
select tests.ok((select created_by_name is not null from public.radiation_requests where id = (select r2 from k94)), 'accès « demander » : demande possible');
select public.radiation_cancel((select r2 from k94), 'Erreur de personne');
select tests.ok((select status from public.radiation_requests where id = (select r2 from k94)) = 'annulee', 'annulation par le service demandeur');
select tests.logout();

select tests.login((select pref from u94));
select tests.throws($$select public.radiation_decide((select r1 from k94), 'refusee', null, null, '  ')$$, 'motif du refus obligatoire', '22023');
select public.radiation_decide((select r1 from k94), 'validee', 'totale', true, 'Faits graves');
select tests.ok((select status = 'validee' and type = 'totale' and requested_type = 'fpe' and all_characters from public.radiation_requests where id = (select r1 from k94)),
  'validée avec changement de type et tout personnage');
select tests.throws($$select public.radiation_decide((select r1 from k94), 'refusee', null, null, 'x')$$, 'déjà traitée', '22023');
select public.radiation_amend((select r1 from k94), 'force_ordre', false, 'Révision');
select tests.ok((select type = 'force_ordre' and not all_characters from public.radiation_requests where id = (select r1 from k94)), 'type modifié après décision');
select tests.ok((select count(*) from public.radiation_messages where request_id = (select r1 from k94) and kind = 'systeme') >= 4, 'historique dans la discussion');
select public.radiation_access_revoke((select acc from k94));
select tests.logout();
select tests.login((select viewer from u94));
select tests.ok((select count(*) from public.radiation_requests) = 0, 'accès retiré : plus rien de visible');
select tests.logout();
select tests.login((select chief from u94));
delete from public.radiation_requests;
select tests.ok((select count(*) from public.radiation_requests) = 2, 'aucune suppression');
select tests.logout();

-- Création par la Préfecture
select tests.login((select pref from u94));
update k94 set r2 = public.radiation_create((select pn from k94),
  '{"target_name":"Pablo TEST","target_discord_id":"556677889900","type":"totale","reasons":"Décision préfectorale","direct":true,"all_characters":true}');
select tests.ok((select status = 'validee' and all_characters and decided_by_name is not null from public.radiation_requests where id = (select r2 from k94)), 'la Préfecture crée une radiation validée directement');
update k94 set r2 = public.radiation_create((select ems from k94), '{"target_name":"Pedro TEST","target_discord_id":"556677889901","type":"secours","reasons":"Pour le compte des EMS"}');
select tests.ok((select status = 'en_attente' and not all_characters from public.radiation_requests where id = (select r2 from k94)), 'la Préfecture crée une demande au nom d''un service');
select tests.logout();
select tests.login((select chief from u94));
update k94 set r2 = public.radiation_create((select pn from k94), '{"target_name":"A B","target_discord_id":"123456","type":"totale","reasons":"abc","direct":true,"all_characters":true}');
select tests.ok((select status = 'en_attente' and not all_characters from public.radiation_requests where id = (select r2 from k94)), 'un service ne peut pas valider directement');
select tests.logout();

-- Rôles Discord lus à la connexion
update public.budget_accounts set discord_role_id = '880000000000000094' where code = 'ems-rad94';
select tests.login((select other from u94));
select tests.throws($$select public.discord_roles_store((select other from u94), '500000000000000194', array['880000000000000094'])$$, 'enregistrement des rôles réservé au serveur', '42501');
select tests.throws($$select public.discord_roles_config_save('123456')$$, 'configuration réservée', '42501');
select tests.logout();
set local role service_role;
select tests.throws($$select public.discord_roles_store((select other from u94), '999999999999', array['880000000000000094'])$$, 'compte Discord différent refusé', '42501');
select public.discord_roles_store((select other from u94), '500000000000000194', array['880000000000000094', 'abc']);
reset role;
select tests.ok((select discord_roles = array['880000000000000094'] from public.profiles where id = (select other from u94)), 'rôles enregistrés (valeurs invalides écartées)');
select tests.login((select other from u94));
select tests.ok((public.radiation_me() -> 'accounts' -> 0 ->> 'name') = 'EMS Rad' and (public.radiation_me() -> 'accounts' -> 0 ->> 'level') = 'demander', 'rôle Discord du service : accès « demander »');
select tests.ok((select count(*) from public.radiation_requests) > 0, 'rôle Discord du service : lecture du registre');
select tests.logout();
select tests.login((select pref from u94));
select public.discord_roles_config_save('123456789012');
select tests.ok((public.discord_roles_config() ->> 'guild_id') = '123456789012', 'serveur Discord configuré');
select tests.logout();

-- Radiation validée : fiche à dessiner, puis message « Radiation TYPE NOM Prénom » sur le salon
select tests.ok((select count(*) from public.radiation_notices) = 2 and (select count(*) from public.radiation_notices where status = 'pending') = 2,
  'une fiche à dessiner par radiation validée (décision et saisie directe)');
select tests.ok((select data ->> 'type' = 'totale' and (data ->> 'allCharacters')::boolean and data ->> 'service' = 'Police Rad' from public.radiation_notices where request_id = (select r1 from k94)),
  'instantané de la fiche : type décidé, portée, service');
select tests.login((select pref from u94));
select public.radiation_amend((select r1 from k94), 'fpe', false, 'Requalification');
select tests.logout();
select tests.ok((select count(*) from public.radiation_notices) = 2, 'modification après validation : pas de seconde fiche');
set role service_role;
select count(*) from public.radiation_notices_pending(10);
select public.radiation_notice_result((select id from public.radiation_notices where request_id = (select r1 from k94)), 'fiches/r1.png', null);
reset role;
select tests.ok((select o.message = 'Radiation TOTALE ' || r.target_name and o.target = 'channel' and o.payload -> 'attachment' ->> 'bucket' = 'radiations'
    and o.payload -> 'attachment' ->> 'path' = 'fiches/r1.png' and o.payload ->> 'type' = 'TOTALE'
  from public.discord_outbox o join public.radiation_requests r on r.id = (select r1 from k94) where o.idempotency_key = 'radiation-validee-' || r.id),
  'message « Radiation TYPE NOM Prénom » avec la fiche jointe');
create temp table k94b as select id, request_id from public.radiation_notices where status = 'pending';
update public.radiation_notices set attempts = 3 where id = (select id from k94b);
select public.radiation_notice_result((select id from k94b), null, 'rendu impossible');
select tests.ok((select payload -> 'attachment' is null from public.discord_outbox where idempotency_key = 'radiation-validee-' || (select request_id from k94b)),
  'après 3 échecs de dessin : message envoyé sans image');
select tests.ok((select count(*) from public.discord_outbox where event_type = 'radiation_validee') = 2, 'un seul message par radiation');
