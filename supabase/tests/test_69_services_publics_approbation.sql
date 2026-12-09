-- Services publics : approbation automatique au rattachement, sans accès Préfecture.
create temp table u as select
  tests.create_user('Admin', '100000000000000001') as admin,
  tests.create_user('Policier', '600000000000000001') as cop,
  tests.create_user('Gendarme', '600000000000000002') as gend,
  tests.create_user('Curieux', '600000000000000003') as other;
grant select on u to authenticated;
create temp table k(pn uuid); grant all on k to authenticated;
select tests.approve((select admin from u), array['budget.manage']);

-- Demande faite avant le rattachement : reste en attente…
select tests.login((select cop from u));
select public.request_access('Jean', 'Police', 'service', 'Police nationale', null);
select tests.logout();
select tests.login((select other from u));
select public.request_access('Paul', 'Curieux', 'service', 'Police nationale', null);
select tests.logout();
select tests.ok((select status from public.profiles where id = (select cop from u)) = 'pending', 'demande seule : reste en attente');

-- … puis approuvée dès le rattachement.
select tests.login((select admin from u));
insert into k(pn) select public.budget_account_save(null, 'Police test', null, true, 1);
select public.budget_member_add((select pn from k), '600000000000000001', 'Policier', 'membre');
select public.budget_member_add((select pn from k), '600000000000000002', 'Gendarme', 'membre');
select tests.logout();
select tests.ok((select status from public.profiles where id = (select cop from u)) = 'approved', 'rattachement : compte approuvé');
select tests.ok((select count(*) from public.access_events where user_id = (select cop from u) and to_status = 'approved') = 1, 'approbation tracée');
select tests.ok((select count(*) from public.notifications where user_id = (select cop from u) and title = 'Votre accès a été approuvé') = 1, 'personne notifiée');
select tests.ok(not private.is_prefecture_staff((select cop from u)), 'approuvé mais pas personnel Préfecture');
select tests.ok((select status from public.profiles where id = (select other from u)) = 'pending', 'non rattaché : reste en attente');
select tests.ok((select status from public.profiles where id = (select gend from u)) = 'pending', 'rattaché sans demande : reste en attente');

-- Rattaché avant de remplir sa demande : approuvé à l'envoi.
select tests.login((select gend from u));
select public.request_access('Luc', 'Gendarme', 'service', 'Gendarmerie', null);
select tests.logout();
select tests.ok((select status from public.profiles where id = (select gend from u)) = 'approved', 'rattaché avant la demande : approuvé à l''envoi');

-- Une demande Préfecture n'est jamais approuvée ainsi.
select tests.ok((select count(*) from public.profiles where access_kind = 'prefecture' and status = 'approved' and approved_by is null and id <> (select admin from u)) = 0,
  'aucune approbation Préfecture automatique');
