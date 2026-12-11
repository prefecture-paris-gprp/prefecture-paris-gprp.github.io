-- Comptes sans formulaire : pas comptés « en attente de validation »
create temp table u as select tests.create_user('Admin', '100000000000000081') as adm, tests.create_user('Nouveau', '100000000000000082') as nouveau;
grant select on u to authenticated;
select tests.approve((select adm from u), array['admin.users']);
update public.profiles set status = 'pending', requested_at = null, access_kind = null where id = (select nouveau from u);
select tests.login((select adm from u));
select tests.ok(not exists (select 1 from jsonb_array_elements(public.my_todo()) x where x ->> 'cle' = 'comptes'), 'formulaire non rempli : rien à valider');
select tests.logout();
update public.profiles set requested_at = now(), access_kind = 'prefecture' where id = (select nouveau from u);
select tests.login((select adm from u));
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) x where x ->> 'cle' = 'comptes' and (x ->> 'nombre')::int = 1), 'formulaire envoyé : compte en attente');
select tests.logout();
