-- Démarches de l'espace citoyen : création d'association, organisation et suggestion d'événement
create temp table u as select tests.create_user('Accueil démarches', '100000000000000131') as staff,
  tests.create_user('Bureau des associations', '100000000000000132') as greffe, tests.create_user('Citoyenne vérifiée', '500000000000000131') as cit,
  tests.create_user('Citoyen sans carte', '500000000000000132') as nocard, tests.create_user('Curieux', '500000000000000133') as other;
grant select on u to authenticated;
select tests.approve((select staff from u), array['contact.manage']);
select tests.approve((select greffe from u), array['associations.manage']);
insert into public.citizen_identities(profile_id, last_name, first_name, birth_date, id_number, image_path, status)
values ((select cit from u), 'MARTIN', 'Léa, Anne', '1995-02-03', 'CNI0000131', 'x', 'verifie');
create temp table k(name text primary key, id uuid); grant all on k to authenticated;

-- Dépôt
select tests.login((select nocard from u));
select tests.throws($$select public.demarche_submit('association', '{"nom":"Asso Sans Carte"}')$$, 'création d''association : carte vérifiée exigée', '42501');
select tests.throws($$select public.demarche_submit('suggestion', '{"titre":"Course de caisses à savon","type":"course","description":"Une course dans les rues en pente du quartier nord.","lieu":"Vinewood"}')$$,
  'suggestion : carte vérifiée exigée aussi', '42501');
select tests.logout();
select tests.login((select cit from u));
insert into k select 'sg', public.demarche_submit('suggestion', '{"titre":"Course de caisses à savon","type":"course","description":"Une course dans les rues en pente du quartier nord.","lieu":"Vinewood"}');
select tests.ok((select status = 'deposee' and ref like 'SG-%' and data->>'lieu' = 'Vinewood' and requester_label <> '' from public.citizen_demarches where id = (select id from k where name = 'sg')),
  'suggestion déposée avec carte vérifiée');
select tests.logout();

select tests.login((select cit from u));
select tests.throws($$select public.demarche_submit('association', '{"nom":"Les Amis du Pain","domaine":"quartier","objet":"Animer la vie du quartier autour du pain.","siege":"3 rue du Pain","membres":"4","activites":"court"}')$$,
  'activités trop courtes refusées', '22023');
select tests.throws($$select public.demarche_submit('association', '{"nom":"Les Amis du Pain","domaine":"pirate","objet":"Animer la vie du quartier autour du pain.","siege":"3 rue du Pain","membres":"4","activites":"Ateliers de fabrication, fête annuelle et marché du dimanche."}')$$,
  'domaine hors liste refusé', '22023');
select tests.throws($$select public.demarche_submit('association', '{"nom":"Les Amis du Pain","domaine":"quartier","objet":"Animer la vie du quartier autour du pain.","siege":"3 rue du Pain","membres":"1","activites":"Ateliers de fabrication, fête annuelle et marché du dimanche."}')$$,
  'deux membres fondateurs au moins', '22023');
insert into k select 'de', public.demarche_submit('association', '{"nom":"Les Amis du Pain","domaine":"quartier","objet":"Animer la vie du quartier autour du pain.","siege":"3 rue du Pain","membres":"4","cotisation":"20","activites":"Ateliers de fabrication, fête annuelle et marché du dimanche.","pirate":"x"}');
select tests.ok((select requester_label = 'Léa MARTIN' and title = 'Les Amis du Pain' and ref like 'DA-%' and (data->>'membres')::int = 4 and not data ? 'pirate'
  from public.citizen_demarches where id = (select id from k where name = 'de')), 'création d''association : identité vérifiée, champs normalisés');
select tests.throws($$select public.demarche_submit('association', '{"nom":"les amis du pain","domaine":"culture","objet":"Une autre association du même nom en ville.","siege":"Ailleurs","membres":"2","activites":"Une autre association du même nom en ville, vraiment."}')$$,
  'deux demandes en cours pour le même nom refusées', '23505');
select tests.throws($$select public.demarche_submit('evenement', jsonb_build_object('titre','Fête du port','type','festival','debut', now() - interval '1 day','fin', now(),'lieu','Port','participants','200','organisateur','particulier','description','Grande fête populaire sur les quais.'))$$,
  'événement dans le passé refusé', '22023');
select tests.throws($$select public.demarche_submit('evenement', jsonb_build_object('titre','Fête du port','type','festival','debut', now() + interval '3 days','fin', now() + interval '4 days','lieu','Port','participants','200','organisateur','association','description','Grande fête populaire sur les quais.'))$$,
  'organisateur association : nom de la structure exigé', '22023');
insert into k select 'ev', public.demarche_submit('evenement', jsonb_build_object('titre','Fête du port','type','festival','debut', now() + interval '3 days','fin', now() + interval '3 days 6 hours',
  'lieu','Port','participants','200','organisateur','particulier','description','Grande fête populaire sur les quais.','besoins', jsonb_build_array('police','secours','pirate','police')));
select tests.ok((select data->'besoins' = '["police", "secours"]'::jsonb or data->'besoins' = '["secours", "police"]'::jsonb from public.citizen_demarches where id = (select id from k where name = 'ev')),
  'besoins filtrés et dédoublonnés');
select tests.throws($$select public.demarche_submit('autre', '{}')$$, 'type inconnu refusé', '22023');
select tests.ok((select count(*) from public.citizen_demarches) = 3, 'la citoyenne ne voit que ses démarches');
select tests.logout();

-- Préfecture
select tests.login((select staff from u));
select tests.ok((select count(*) from public.demarche_inbox()) = 3 and (select count(*) from public.notifications where user_id = (select staff from u) and entity = 'citizen_demarches') = 3,
  'accueil : boîte des démarches et notifications');
select public.demarche_take((select id from k where name = 'ev'));
select tests.ok((select status = 'instruction' and assigned_name is not null from public.citizen_demarches where id = (select id from k where name = 'ev')), 'prise en charge');
select tests.throws($$select public.demarche_decide((select id from k where name = 'ev'), 'complement', '')$$, 'complément : motif obligatoire', '22023');
select public.demarche_decide((select id from k where name = 'ev'), 'complement', 'Précisez le plan de circulation.');
select tests.throws($$select public.demarche_create_association((select id from k where name = 'de'), 'Les Amis du Pain', null, null)$$, 'l''accueil ne crée pas d''association', '42501');
select tests.logout();

select tests.login((select greffe from u));
select tests.ok((select count(*) from public.demarche_inbox()) = 1, 'bureau des associations : uniquement les créations d''association');
select tests.throws($$select public.demarche_take((select id from k where name = 'ev'))$$, 'bureau des associations : pas les événements', '42501');
select tests.logout();

select tests.login((select cit from u));
select tests.ok((select count(*) from public.notifications where user_id = (select cit from u) and title = 'Complément demandé' and priority = 'high') = 1, 'complément notifié au demandeur');
select tests.ok(public.demarche_reply((select id from k where name = 'ev'), 'Plan joint : la rue du port sera fermée de 18 h à minuit.') is not null, 'réponse du demandeur');
select tests.ok((select status = 'instruction' from public.citizen_demarches where id = (select id from k where name = 'ev')), 'réponse au complément : retour en instruction');
select tests.throws($$select public.demarche_decide((select id from k where name = 'ev'), 'acceptee', null)$$, 'le demandeur ne décide pas', '42501');
select tests.logout();

select tests.login((select other from u));
select tests.throws($$select public.demarche_reply((select id from k where name = 'ev'), 'Intrus')$$, 'un tiers n''écrit pas dans la démarche', '42501');
select tests.ok((select count(*) from public.citizen_demarche_messages) = 0, 'un tiers ne lit pas les échanges');
select tests.logout();

select tests.login((select staff from u));
select public.demarche_decide((select id from k where name = 'ev'), 'acceptee', 'Autorisé ; présence policière prévue.');
select tests.throws($$select public.demarche_decide((select id from k where name = 'ev'), 'refusee', 'Trop tard')$$, 'décision définitive', '22023');
select public.demarche_decide((select id from k where name = 'sg'), 'refusee', 'Déjà prévue au calendrier.');
select tests.ok((select count(*) from public.citizen_demarche_messages where demarche_id = (select id from k where name = 'sg') and body like 'Suggestion non retenue%') = 1,
  'suggestion : décision libellée « non retenue »');
select tests.logout();

select tests.login((select greffe from u));
insert into k select 'co', public.demarche_create_association((select id from k where name = 'de'), 'Les Amis du Pain', 'Animer la vie du quartier.', '3 rue du Pain');
select tests.logout();
select tests.ok((select a.name = 'Les Amis du Pain' and a.rna is not null and d.status = 'acceptee' and d.association_id = a.id
  from public.citizen_demarches d join public.associations a on a.id = d.association_id where d.id = (select id from k where name = 'de')), 'association créée depuis la demande');
select tests.ok((select discord_id = '500000000000000131' and role = 'president' and revoked_at is null from public.association_access where association_id = (select id from k where name = 'co')),
  'la demandeuse devient présidente');
select tests.ok((select count(*) from public.notifications where user_id = (select cit from u) and link = '/association/' || (select id from k where name = 'co')) = 1,
  'présidente notifiée avec le lien vers son association');

select tests.login((select cit from u));
select tests.throws($$select public.demarche_cancel((select id from k where name = 'de'))$$, 'démarche close : plus d''annulation', '22023');
select tests.throws($$select public.demarche_submit('association', '{"nom":"Les amis du pain","domaine":"culture","objet":"Une autre association du même nom en ville.","siege":"Ailleurs","membres":"2","activites":"Une autre association du même nom en ville, vraiment."}')$$,
  'nom d''association existante refusé', '23505');
select tests.throws($$insert into public.citizen_demarches(ref, kind, requester_id, requester_label, title, data) values ('X', 'suggestion', (select other from u), 'X', 'XX', '{}')$$,
  'pas d''écriture directe', '42501');
select tests.logout();
