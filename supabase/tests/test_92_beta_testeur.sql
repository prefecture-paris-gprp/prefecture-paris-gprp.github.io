-- Badge bêta-testeur
create function tests.audit92(p text) returns bigint language sql security definer set search_path = '' as $$ select count(*) from public.audit_log where action = 'beta_tester_grant' and entity_id = p $$;
grant execute on function tests.audit92(text) to authenticated;
create temp table u92 as select tests.create_user('Admin', '100000000000000192') as adm, tests.create_user('Testeur', '100000000000000292') as usr;
grant select on u92 to authenticated;
select tests.approve((select adm from u92), array['admin.users']);
select tests.approve((select usr from u92), array[]::text[]);
select tests.login((select usr from u92));
select tests.throws($$select public.admin_set_beta_tester((select usr from u92), true, null)$$, 'on ne se donne pas le badge soi-même', '42501');
select tests.logout();
select tests.login((select adm from u92));
select public.admin_set_beta_tester((select usr from u92), true, 'Tests de la paie');
select tests.ok((select beta_tester_at is not null and beta_tester_by_name is not null from public.profiles where id = (select usr from u92)), 'badge accordé');
select public.admin_set_beta_tester((select usr from u92), true, null);
select tests.ok(tests.audit92((select usr from u92)::text) = 1, 'pas de doublon si déjà bêta-testeur');
select public.admin_set_beta_tester((select usr from u92), false, 'Fin des tests');
select tests.ok((select beta_tester_at is null from public.profiles where id = (select usr from u92)), 'badge retiré');
select tests.throws($$select public.admin_set_beta_tester(gen_random_uuid(), true, null)$$, 'compte inconnu', 'P0002');
select tests.logout();
