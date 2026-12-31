-- Contexte d'ouverture en une requête ; rôles Discord réécrits seulement s'ils changent
create temp table u as select tests.create_user('Agent Contexte', '100000000000000601') as a;
grant select on u to authenticated;
select tests.approve((select a from u), array['finance.read']);
select tests.login((select a from u));
select tests.ok((public.my_context() -> 'profile' ->> 'id') = (select a from u)::text, 'profil renvoyé');
select tests.ok((public.my_context() -> 'permissions') ? 'finance.read', 'permissions renvoyées');
select tests.ok(jsonb_typeof(public.my_context() -> 'companies') = 'array', 'entreprises : liste');
select tests.ok(public.my_context() ? 'permis_depot', 'dépôt de permis renvoyé');
select tests.ok((public.my_context() ->> 'portable') = 'false', 'accès portable renvoyé (fermé)');
select tests.logout();
select public.discord_roles_store((select a from u), '100000000000000601', array['990000000000000601']);
create temp table t1 as select discord_roles_at from public.profiles where id = (select a from u);
select pg_sleep(0.01);
select public.discord_roles_store((select a from u), '100000000000000601', array['990000000000000601']);
select tests.ok((select discord_roles_at from public.profiles where id = (select a from u)) = (select discord_roles_at from t1), 'rôles identiques : profil non réécrit');
select public.discord_roles_store((select a from u), '100000000000000601', array['990000000000000602']);
select tests.ok((select discord_roles from public.profiles where id = (select a from u)) = array['990000000000000602'], 'rôles changés : profil mis à jour');
select tests.throws($$select public.discord_roles_store((select a from u), '100000000000000699', '{}')$$, 'autre compte Discord refusé', '42501');
