-- Version portable : rôles autorisés pour les rétentions
create temp table u as select tests.create_user('Admin Ret', '100000000000000501') as adm, tests.create_user('Agent Ret', '100000000000000502') as ag;
grant select on u to authenticated;
select tests.approve((select adm from u), array['admin.permissions', 'permis.decide']);
select tests.approve((select ag from u));
update public.profiles set discord_roles = array['990000000000000505'] where id = (select ag from u);
select tests.login((select adm from u));
select public.permis_depot_config_save('123456789012', array['990000000000000505']);
select tests.logout();
select tests.ok(not private.portable_allowed((select ag from u)), 'rôle rétentions : fermé par défaut');
select tests.login((select adm from u));
select tests.throws($$select public.portable_group_set('retention', gen_random_uuid(), true)$$, 'pas de réglage individuel pour les rôles', '22023');
select public.portable_group_set('retention', null, true);
select tests.ok((public.portable_groups_list() -> 'categories' ->> 'retention')::boolean, 'interrupteur rétentions activé');
select tests.ok((public.portable_groups_list() ->> 'retention_members')::int >= 1, 'personnes concernées comptées');
select tests.logout();
select tests.ok(private.portable_allowed((select ag from u)), 'rôle rétentions : ouvert');
update public.profiles set discord_roles = '{}' where id = (select ag from u);
select tests.ok(not private.portable_allowed((select ag from u)), 'rôle retiré : plus d''accès');
