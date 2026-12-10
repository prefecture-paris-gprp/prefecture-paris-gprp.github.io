-- Arrêtés au modèle officiel : numérotation AAAA-NNNNN, numéro choisi, visas et signataire
create temp table u as select tests.create_user('Redacteur', '100000000000000081') as boss;
grant select on u to authenticated, anon;
select tests.approve((select boss from u), array['citizens.publish']);
create temp table k(a uuid, b uuid, c uuid); grant all on k to authenticated, anon; insert into k default values;
create temp table y as select to_char(now() at time zone 'Europe/Paris', 'YYYY') as y; grant select on y to authenticated, anon;

select tests.login((select boss from u));
update k set a = public.citizen_post_save(null, jsonb_build_object('kind', 'arrete', 'title', 'Portant renforcement des mesures de sécurité', 'body', 'ARTICLE 1 — Objet',
  'signed_by', 'Mathys MARQUINA', 'model', jsonb_build_object('visas', 'VU le Code ;', 'qualite', 'Pour le préfet de police,', 'numero', (select y from y) || '-00006', 'faitLe', '2026-11-09')), true);
select tests.ok((select ref from public.citizen_posts where id = (select a from k)) = (select y from y) || '-00006', 'numéro choisi attribué à la publication');
update k set b = public.citizen_post_save(null, '{"kind":"arrete","title":"Arrêté suivant","body":"ARTICLE 1"}', true);
select tests.ok((select ref from public.citizen_posts where id = (select b from k)) = (select y from y) || '-00007', 'numéro suivant automatique');
select tests.throws($$select public.citizen_post_save(null, jsonb_build_object('kind', 'arrete', 'title', 'Doublon', 'body', 'x', 'model', jsonb_build_object('numero', (select y from y) || '-00006')), false)$$,
  'numéro déjà utilisé refusé', '23505');
select tests.throws($$select public.citizen_post_save(null, '{"kind":"arrete","title":"Mauvais","body":"x","model":{"numero":"AP-12"}}', false)$$, 'format du numéro vérifié', '22023');
select tests.throws($$select public.citizen_post_save(null, '{"kind":"arrete","title":"Date","body":"x","model":{"faitLe":"09/11/2026"}}', false)$$, 'date de signature vérifiée', '22023');
-- Brouillon avec numéro choisi, publié ensuite par l'action « publier »
update k set c = public.citizen_post_save(null, jsonb_build_object('kind', 'arrete', 'title', 'Brouillon numéroté', 'body', 'x', 'model', jsonb_build_object('numero', (select y from y) || '-00042')), false);
select tests.ok((select ref is null from public.citizen_posts where id = (select c from k)), 'brouillon : pas encore de numéro');
select public.citizen_post_action((select c from k), 'publier');
select tests.ok((select ref from public.citizen_posts where id = (select c from k)) = (select y from y) || '-00042', 'publication : numéro choisi');
-- Le numéro d'un arrêté publié ne change plus
select public.citizen_post_save((select a from k), jsonb_build_object('kind', 'arrete', 'title', 'Portant renforcement', 'body', 'ARTICLE 1',
  'model', jsonb_build_object('numero', (select y from y) || '-00099', 'visas', 'VU ;')), false);
select tests.ok((select ref from public.citizen_posts where id = (select a from k)) = (select y from y) || '-00006', 'numéro inchangé après modification');
-- Une information n'a pas de modèle
select public.citizen_post_save(null, '{"kind":"information","title":"Info","body":"x","model":{"visas":"VU"}}', true);
select tests.ok((select model is null from public.citizen_posts where kind = 'information'), 'information : pas de modèle');
select tests.logout();

set role anon;
select tests.ok((select model ->> 'visas' from public.citizen_posts_public('arrete') where title = 'Portant renforcement') = 'VU ;', 'visas lisibles sans connexion');
select tests.ok((select bool_and(not (model ? 'numero')) from public.citizen_posts_public('arrete') where model is not null), 'numéro souhaité non exposé');
reset role;
