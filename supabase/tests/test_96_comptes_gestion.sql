-- Comptes de gestion : toutes les permissions, approbation automatique, hors RP
create temp table u96 as select tests.create_user('Admin Proprio', '100000000000000196') as owner, tests.create_user('Agent RP', '100000000000000296') as agent;
grant select on u96 to authenticated;
select tests.approve((select owner from u96), array['admin.permissions', 'admin.users']);
select tests.approve((select agent from u96), array['permis.read']);
create temp table k96(g uuid, mgr uuid); grant all on k96 to authenticated; insert into k96 default values;

select tests.login((select agent from u96));
select tests.throws($$select public.site_manager_add('300000000000000196', 'Gestion Un')$$, 'un agent n''ajoute pas de compte de gestion', '42501');
select tests.logout();

select tests.login((select owner from u96));
select tests.throws($$select public.site_manager_add('abc', 'Gestion Un')$$, 'ID Discord en chiffres', '22023');
update k96 set g = public.site_manager_add('300000000000000196', 'Gestion Un', 'Développeur');
select tests.throws($$select public.site_manager_add('300000000000000196', 'Gestion Un')$$, 'pas de doublon', '23505');
select tests.logout();

-- Inscription après l'ajout : approuvé automatiquement
update k96 set mgr = tests.create_user('Gestion Un', '300000000000000196');
select tests.ok((select status = 'approved' from public.profiles where id = (select mgr from k96)), 'compte de gestion approuvé à l''inscription');

select tests.login((select mgr from k96));
select tests.ok((select count(*) from public.my_permissions()) = (select count(*) from public.permissions), 'toutes les permissions du site');
select tests.ok(private.has_perm('radiations.manage') and private.has_perm('permis.decide'), 'permissions effectives');
select tests.ok(public.site_manager_me() ->> 'mode' = 'admin', 'reconnu comme compte de gestion, mode administrateur');
select tests.ok(private.is_prefecture_staff(auth.uid()), 'accès aux pages du personnel pour lui-même');
select tests.throws($$select public.site_manager_add('300000000000000296', 'Gestion Deux')$$, 'un compte de gestion n''ajoute pas d''autre compte de gestion', '42501');
select tests.ok((select count(*) from public.site_managers_list()) = 1 and not (select can_edit from public.site_managers_list() limit 1), 'liste visible, sans modification');
select tests.logout();

select tests.login((select agent from u96));
select tests.ok(not private.is_prefecture_staff((select mgr from k96)), 'hors RP : pas dans le personnel pour les autres');
select tests.ok((select count(*) from public.profiles where id = (select mgr from k96)) = 0, 'hors RP : absent de l''annuaire');
select tests.logout();
select tests.ok(not exists (select 1 from private.holders_of('permis.decide') h where h = (select mgr from k96)), 'hors RP : pas destinataire des notifications de travail');

-- Bascule en mode RP puis retour
select tests.login((select mgr from k96));
select public.site_manager_set_mode('rp');
select tests.ok((select count(*) from public.my_permissions()) = 0, 'mode RP : seulement les droits RP (aucun ici)');
select tests.logout();
select tests.login((select agent from u96));
select tests.ok(private.is_prefecture_staff((select mgr from k96)), 'mode RP : visible comme personnel par les autres');
select tests.throws($$select public.site_manager_set_mode('admin')$$, 'seul un compte de gestion bascule', '42501');
select tests.logout();
select tests.login((select mgr from k96));
select public.site_manager_set_mode('admin');
select tests.ok((select count(*) from public.my_permissions()) = (select count(*) from public.permissions), 'retour en mode administrateur : toutes les permissions');
select tests.logout();

select tests.login((select owner from u96));
select public.site_manager_revoke((select g from k96), 'Fin de mission');
select tests.logout();
select tests.login((select mgr from k96));
select tests.ok((select count(*) from public.my_permissions()) = 0, 'compte retiré : plus aucune permission');
select tests.logout();
