-- Galerie d'images : public ciblé contrôlé côté serveur.
create temp table u as select
  tests.create_user('Admin', '100000000000000001') as admin,
  tests.create_user('Agent accueil', '100000000000000002') as acc,
  tests.create_user('Agent sécurité', '100000000000000003') as sec,
  tests.create_user('Patron', '500000000000000001') as patron,
  tests.create_user('Policier', '600000000000000001') as cop,
  tests.create_user('Gendarme', '600000000000000002') as gend;
grant select on u to authenticated;
create temp table k(s_acc uuid, s_sec uuid, pn uuid, gd uuid, co uuid); grant all on k to authenticated;
insert into k(s_acc, s_sec) values (
  (select id from public.services order by sort_order, name limit 1),
  (select id from public.services order by sort_order, name offset 1 limit 1));
select tests.approve((select admin from u), array['gallery.manage', 'budget.manage', 'companies.manage']);
select tests.approve((select acc from u));
select tests.approve((select sec from u));
update public.profiles set service_id = (select s_acc from k) where id = (select acc from u);
update public.profiles set service_id = (select s_sec from k) where id = (select sec from u);

select tests.login((select admin from u));
update k set co = public.company_create('Galerie SARL', 'Test', '500000000000000001', 'Patron', 'aucune', null, 'test');
update k set pn = public.budget_account_save(null, 'Police test', null, true, 1), gd = public.budget_account_save(null, 'Gendarmerie test', null, true, 2);
select public.budget_member_add((select pn from k), '600000000000000001', 'Policier', 'membre');
select public.budget_member_add((select gd from k), '600000000000000002', 'Gendarme', 'membre');
select tests.logout();

-- Fichiers déposés (le stockage réel est simulé)
insert into storage.objects(bucket_id, name) select 'gallery', n || '.jpg' from (values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003'),
  ('00000000-0000-0000-0000-000000000004'), ('00000000-0000-0000-0000-000000000005'), ('00000000-0000-0000-0000-000000000006'),
  ('00000000-0000-0000-0000-000000000007')) v(n);

select tests.login((select acc from u));
select tests.throws($$select public.gallery_image_add('00000000-0000-0000-0000-000000000001.jpg', 'x', 'tous', null, null)$$,
  'sans gallery.manage : ajout refusé', '42501');
select tests.logout();

select tests.login((select admin from u));
select public.gallery_image_add('00000000-0000-0000-0000-000000000001.jpg', 'Pour tous', 'tous', null, null);
select public.gallery_image_add('00000000-0000-0000-0000-000000000002.jpg', 'Préfecture', 'prefecture', null, null);
select public.gallery_image_add('00000000-0000-0000-0000-000000000003.jpg', 'Accueil', 'services_prefecture', array[(select s_acc from k)], null);
select public.gallery_image_add('00000000-0000-0000-0000-000000000004.jpg', 'Entreprises', 'entreprises', null, null);
select public.gallery_image_add('00000000-0000-0000-0000-000000000005.jpg', 'Services publics', 'services_publics', null, null);
select public.gallery_image_add('00000000-0000-0000-0000-000000000006.jpg', 'Police', 'services_publics', null, array[(select pn from k)]);
select tests.throws($$select public.gallery_image_add('00000000-0000-0000-0000-000000000007.jpg', 'x', 'services_prefecture', '{}', null)$$,
  'service de la Préfecture à choisir', '22023');
select tests.throws($$select public.gallery_image_add('00000000-0000-0000-0000-000000000099.jpg', 'x', 'tous', null, null)$$,
  'fichier absent refusé', 'P0002');
select tests.throws($$select public.gallery_image_add('00000000-0000-0000-0000-000000000007.jpg', 'x', 'autre', null, null)$$,
  'public inconnu refusé', '22023');
select tests.ok((select count(*) from public.gallery_images) = 6, 'le gestionnaire voit toutes les images');
select tests.logout();

create function tests.captions() returns text language sql as $$
  select coalesce(string_agg(caption, ',' order by caption), '') from public.gallery_images $$;
select tests.login((select acc from u));
select tests.ok(tests.captions() = 'Accueil,Pour tous,Préfecture', 'agent de l''accueil : tous, Préfecture et son service');
select tests.logout();
select tests.login((select sec from u));
select tests.ok(tests.captions() = 'Pour tous,Préfecture', 'agent d''un autre service : pas l''image réservée à l''accueil');
select tests.logout();
select tests.login((select patron from u));
select tests.ok(tests.captions() = 'Entreprises,Pour tous', 'dirigeant : tous et entreprises');
select tests.logout();
select tests.login((select cop from u));
select tests.ok(tests.captions() = 'Police,Pour tous,Services publics', 'policier : tous, services publics et son service');
select tests.ok((select count(*) from storage.objects where bucket_id = 'gallery') = 3, 'stockage : seuls les fichiers visibles sont lisibles');
select tests.logout();
select tests.login((select gend from u));
select tests.ok(tests.captions() = 'Pour tous,Services publics', 'gendarme : pas l''image réservée à la police');
select tests.logout();

-- Désactivation, ordre, retrait
select tests.login((select admin from u));
select public.gallery_image_update((select id from public.gallery_images where caption = 'Pour tous'), 'Pour tous', 'tous', null, null, false);
select public.gallery_reorder(array(select id from public.gallery_images order by caption desc));
select tests.ok((select caption from public.gallery_images order by sort_order limit 1) = 'Services publics', 'ordre d''affichage enregistré');
select tests.ok(public.gallery_image_delete((select id from public.gallery_images where caption = 'Entreprises')) = '00000000-0000-0000-0000-000000000004.jpg',
  'retrait : renvoie le fichier à supprimer');
select tests.logout();
select tests.login((select patron from u));
select tests.ok(tests.captions() = '', 'image désactivée ou retirée : plus visible');
select tests.logout();
select tests.ok((select count(*) from public.audit_log where action like 'gallery_%') = 8, 'actions journalisées');
