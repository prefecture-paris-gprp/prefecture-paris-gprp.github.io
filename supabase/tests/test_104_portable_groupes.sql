-- Version portable : accès par service public et par entreprise
create temp table u as select tests.create_user('Admin Portable', '100000000000000401') as adm,
  tests.create_user('Agent Police', '100000000000000402') as pol, tests.create_user('Patron Garage', '100000000000000403') as pat;
grant select on u to authenticated;
select tests.approve((select adm from u), array['admin.permissions']);
select tests.approve((select pol from u));
select tests.approve((select pat from u));
insert into public.budget_accounts(code, name, kind) values ('police-p104', 'Police Portable', 'service'), ('ems-p104', 'EMS Portable', 'service');
insert into public.budget_account_members(account_id, discord_id, name, role) select id, '100000000000000402', 'Agent Police', 'membre' from public.budget_accounts where code = 'police-p104';
insert into public.companies(code, name, activity) values ('ENT-P104', 'Garage Portable', 'Garage');
insert into public.company_leaders(company_id, discord_id, rp_name) select id, '100000000000000403', 'Patron Garage' from public.companies where code = 'ENT-P104';
create temp table ids as select (select id from public.budget_accounts where code = 'police-p104') as svc, (select id from public.companies where code = 'ENT-P104') as co;
grant select on ids to authenticated;

select tests.ok(not private.portable_allowed((select pol from u)), 'service : fermé par défaut');
select tests.ok(not private.portable_allowed((select pat from u)), 'entreprise : fermée par défaut');

select tests.login((select pol from u));
select tests.throws($$select public.portable_group_set('service', null, true)$$, 'réglage réservé à la gestion des permissions', '42501');
select tests.throws($$select public.portable_code_create()$$, 'code refusé sans accès', '42501');
select tests.logout();

select tests.login((select adm from u));
select public.portable_group_set('service', null, true);
select tests.ok((public.portable_groups_list() -> 'categories' ->> 'service')::boolean, 'catégorie services activée');
select tests.logout();
select tests.ok(private.portable_allowed((select pol from u)), 'service : ouvert par la catégorie');

select tests.login((select adm from u));
select public.portable_group_set('service', (select svc from ids), false);
select tests.logout();
select tests.ok(not private.portable_allowed((select pol from u)), 'service : fermé en particulier malgré la catégorie');

select tests.login((select adm from u));
select public.portable_group_set('service', (select svc from ids), null);
select public.portable_group_set('entreprise', (select co from ids), true);
select tests.logout();
select tests.ok(private.portable_allowed((select pol from u)), 'service : retour au réglage de la catégorie');
select tests.ok(private.portable_allowed((select pat from u)), 'entreprise : ouverte en particulier');

select tests.login((select pat from u));
select tests.ok((public.portable_my_access() -> 'companies') ? (select co from ids)::text, 'entreprise listée pour la version portable');
select tests.ok((public.portable_code_create() ->> 'code') is not null, 'code généré par le dirigeant');
select tests.logout();

update public.company_leaders set ended_at = now() where discord_id = '100000000000000403';
select tests.ok(not private.portable_allowed((select pat from u)), 'ancien dirigeant : plus d''accès');
select tests.ok((select count(*) from public.audit_log where action = 'portable_group_set') >= 4, 'réglages journalisés');
