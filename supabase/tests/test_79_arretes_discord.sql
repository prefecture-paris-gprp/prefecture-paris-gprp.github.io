-- Annonce Discord des arrêtés publiés et abrogés
create temp table u as select tests.create_user('Redacteur Discord', '100000000000000111') as boss;
grant select on u to authenticated;
select tests.approve((select boss from u), array['citizens.publish']);
create temp table k(arr uuid, info uuid);
grant all on k to authenticated;
insert into k default values;
select tests.login((select boss from u));
update k set arr = public.citizen_post_save(null, '{"kind":"arrete","title":"Portant interdiction des feux","body":"ARTICLE 1 — Objet\nTexte"}', false);
update k set info = public.citizen_post_save(null, '{"kind":"information","title":"Fermeture","body":"x"}', true);
select tests.logout();
select tests.ok(not exists (select 1 from public.discord_outbox where event_type like 'arrete_%'), 'brouillon et information : aucune annonce');
select tests.login((select boss from u));
select public.citizen_post_action((select arr from k), 'publier');
select tests.logout();
select tests.ok((select payload ->> 'numero' = (select ref from public.citizen_posts where id = (select arr from k)) and link = '/citoyens/arretes/' || (select arr from k)
  from public.discord_outbox where event_type = 'arrete_publie'), 'publication annoncée avec numéro et lien');
select tests.login((select boss from u));
select public.citizen_post_action((select arr from k), 'abroger', 'Remplacé par un nouvel arrêté');
select tests.logout();
select tests.ok((select payload ->> 'motif' from public.discord_outbox where event_type = 'arrete_abroge') = 'Remplacé par un nouvel arrêté', 'abrogation annoncée avec le motif');
update public.notification_events set enabled = false where code = 'arrete_publie';
select tests.login((select boss from u));
select public.citizen_post_save(null, '{"kind":"arrete","title":"Portant autre mesure","body":"ARTICLE 1 — Objet\nTexte"}', true);
select tests.logout();
select tests.ok((select count(*) from public.discord_outbox where event_type = 'arrete_publie') = 1, 'événement désactivé : pas d''annonce');
