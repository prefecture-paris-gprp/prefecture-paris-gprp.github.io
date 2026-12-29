-- Numéros SIREN / SIRET / RNA et pièces jointes des messages
create temp table u as select tests.create_user('Accueil PJ', '100000000000000111') as staff,
  tests.create_user('Citoyen PJ', '500000000000000111') as citizen, tests.create_user('Curieux PJ', '500000000000000112') as other,
  tests.create_user('Asso PJ', '100000000000000113') as mgr;
grant select on u to authenticated;
insert into public.citizen_identities(profile_id, last_name, first_name, birth_date, id_number, image_path, status)
values ((select citizen from u), 'PJ', 'Citoyen', '1990-01-01', 'CNI0000831', 'x', 'verifie');
select tests.approve((select staff from u), array['contact.manage']);
select tests.approve((select mgr from u), array['associations.manage']);
insert into public.services(code, name) values ('accueil-pj83', 'Accueil test 83');
create temp table k(name text primary key, v text); grant all on k to authenticated;

-- Numéros des entreprises
insert into public.companies(code, name, activity, siren, siret) values ('ENT-PJ83', 'Garage PJ', 'Garage', '000000000', '00000000000000');
select tests.ok((select siren ~ '^[1-9][0-9]{8}$' and siren <> '000000000' and private.luhn_ok(siren) from public.companies where code = 'ENT-PJ83'),
  'SIREN généré par le site (9 chiffres, clé de Luhn), valeur fournie ignorée');
select tests.ok((select siret = siren || '0001' || right(siret, 1) and private.luhn_ok(siret) from public.companies where code = 'ENT-PJ83'), 'SIRET = SIREN + NIC du siège, clé valide');
select tests.ok((select bool_and(siren is not null and private.luhn_ok(siren) and private.luhn_ok(siret)) from public.companies), 'toutes les entreprises ont leurs numéros');
select tests.ok(private.luhn_ok('732829320') and private.luhn_ok('73282932000074') and not private.luhn_ok('732829321'), 'clé de Luhn : contrôle sur des numéros réels');
select tests.throws($$update public.companies set siren = '123456782' where code = 'ENT-PJ83'$$, 'SIREN non modifiable', '42501');
update public.companies set name = 'Garage PJ renommé' where code = 'ENT-PJ83';
select tests.ok((select name = 'Garage PJ renommé' from public.companies where code = 'ENT-PJ83'), 'les autres modifications restent possibles');

-- Numéros des associations
select tests.login((select mgr from u));
insert into k select 'a', public.association_create('Asso PJ', null, null, null, null);
select tests.ok((select rna ~ '^W75[0-9]{7}$' and private.luhn_ok(siren) and left(siret, 9) = siren and private.luhn_ok(siret)
  from public.associations where id = (select v::uuid from k where name = 'a')), 'association : RNA W + 9 chiffres, SIREN et SIRET');
select tests.logout();
select tests.ok((select count(distinct siren) = count(*) from (select siren from public.companies union all select siren from public.associations) s), 'SIREN uniques');
select tests.throws($$update public.associations set rna = 'W750000000' where id = (select v::uuid from k where name = 'a')$$, 'RNA non modifiable', '42501');

-- Pièces jointes : dépôt dans son dossier uniquement
select tests.login((select citizen from u));
insert into storage.objects(bucket_id, name) values ('pieces-jointes', (select citizen from u) || '/11111111-1111-4111-8111-111111111111/permis.pdf');
select tests.throws($$insert into storage.objects(bucket_id, name) values ('pieces-jointes', (select other from u) || '/11111111-1111-4111-8111-111111111111/x.pdf')$$, 'dépôt dans le dossier d''un autre refusé');
select tests.throws($$select public.contact_send('citoyen', null, null, 'Pièce manquante', 'Voici', jsonb_build_array(jsonb_build_object('path', (select citizen from u) || '/22222222-2222-4222-8222-222222222222/absent.pdf', 'name', 'absent.pdf')))$$,
  'fichier non déposé refusé', '22023');
insert into k select 't', public.contact_send('citoyen', null, (select id from public.services where code = 'accueil-pj83'), 'Avec pièce jointe', 'Voici mon permis',
  jsonb_build_array(jsonb_build_object('path', (select citizen from u) || '/11111111-1111-4111-8111-111111111111/permis.pdf', 'name', 'permis.pdf', 'size', 1234, 'type', 'application/pdf')));
select tests.ok((select attachments -> 0 ->> 'name' = 'permis.pdf' and (attachments -> 0 ->> 'size')::int = 1234 from public.contact_messages where thread_id = (select v::uuid from k where name = 't')),
  'message de contact avec pièce jointe');
select tests.ok(public.contact_reply((select v::uuid from k where name = 't'), 'Sans pièce') is not null, 'envoi sans pièce jointe inchangé');
select tests.logout();

select tests.login((select other from u));
select tests.ok((select count(*) from storage.objects where bucket_id = 'pieces-jointes') = 0, 'un tiers ne voit pas le fichier');
select tests.throws($$select public.contact_send('citoyen', null, null, 'Vol de pièce', 'x', jsonb_build_array(jsonb_build_object('path', (select citizen from u) || '/11111111-1111-4111-8111-111111111111/permis.pdf', 'name', 'p.pdf')))$$,
  'joindre le fichier d''un autre refusé', '22023');
select tests.logout();

select tests.login((select staff from u));
select tests.ok((select count(*) from storage.objects where bucket_id = 'pieces-jointes') = 1, 'la Préfecture voit la pièce jointe du message');
insert into storage.objects(bucket_id, name) values ('pieces-jointes', (select staff from u) || '/33333333-3333-4333-8333-333333333333/reponse.png');
select tests.ok(public.contact_reply((select v::uuid from k where name = 't'), 'Voici la réponse',
  jsonb_build_array(jsonb_build_object('path', (select staff from u) || '/33333333-3333-4333-8333-333333333333/reponse.png', 'name', 'reponse.png'))) is not null, 'réponse avec pièce jointe');
select tests.throws($$select public.contact_reply((select v::uuid from k where name = 't'), 'Trop', (select jsonb_agg(jsonb_build_object('path', 'x', 'name', 'x')) from generate_series(1, 11)))$$,
  'plus de dix pièces refusées', '22023');
select tests.logout();

select tests.login((select citizen from u));
select tests.ok((select count(*) from storage.objects where bucket_id = 'pieces-jointes') = 2, 'le citoyen voit la pièce jointe de la réponse');
select tests.ok((select count(*) from public.contact_messages where attachments <> '[]') = 2, 'deux messages avec pièce jointe');
select tests.logout();

-- Les versions de base ne sont pas appelables directement
select tests.login((select citizen from u));
select tests.throws($$select private.contact_reply_base((select v::uuid from k where name = 't'), 'x')$$, 'fonction interne non appelable', '42501');
select tests.logout();
