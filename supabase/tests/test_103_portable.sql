-- Version portable : code à usage unique, appareil, révocation
create temp table u as select tests.create_user('Agent Portable', '100000000000000301') as a, tests.create_user('Sans Droit', '100000000000000302') as b;
grant select on u to authenticated;
select tests.approve((select a from u), array['portable.access']);
select tests.approve((select b from u), array['radiations.read']);

select tests.login((select b from u));
select tests.throws($$select public.portable_code_create()$$, 'code refusé sans la permission', '42501');
select tests.logout();

select tests.login((select a from u));
create temp table c1 as select public.portable_code_create() ->> 'code' as code;
create temp table c2 as select public.portable_code_create() ->> 'code' as code;
select tests.logout();
select tests.ok((select code ~ '^[A-HJ-NP-Z2-9]{8}$' from c2), 'code de 8 caractères sans O/0/I/1');
select tests.throws($$select public.portable_pair_claim((select code from c1))$$, 'ancien code annulé par le nouveau', '22023');
select tests.ok((select public.portable_pair_claim(lower((select code from c2))) ->> 'user_id') = (select a from u)::text, 'code valide : compte retrouvé');
select tests.throws($$select public.portable_pair_claim((select code from c2))$$, 'code utilisable une seule fois', '22023');
select tests.login((select a from u));
create temp table c3 as select public.portable_code_create(2, 24) ->> 'code' as code;
select tests.throws($$select public.portable_code_create(1, 5)$$, 'durée invalide refusée', '22023');
select tests.logout();
select tests.ok((select public.portable_pair_claim((select code from c3)) ->> 'user_id') = (select a from u)::text, 'code multiple : 1er appareil');
select tests.ok((select public.portable_pair_claim((select code from c3)) ->> 'user_id') = (select a from u)::text, 'code multiple : 2e appareil');
select tests.throws($$select public.portable_pair_claim((select code from c3))$$, 'code multiple : limite atteinte', '22023');

-- Appareil enregistré, vu par son propriétaire, puis révoqué
create temp table dv as select public.portable_device_register((select a from u), '11111111-2222-3333-4444-555555555555', 'Téléphone de test') as id;
grant select on dv to authenticated;
select tests.login((select a from u));
select tests.ok((select count(*) from public.portable_devices_list()) = 1, 'appareil listé');
select tests.throws($$select public.portable_devices_list(true)$$, 'liste de tous les appareils réservée', '42501');
select tests.logout();
select tests.login((select b from u));
select tests.throws($$select public.portable_device_revoke((select id from dv))$$, 'un autre compte ne peut pas révoquer', '42501');
select tests.logout();

-- Contrôle avant requête : session portable active acceptée, révoquée refusée
select set_config('request.jwt.claims', '{"session_id":"11111111-2222-3333-4444-555555555555"}', false);
select private.portable_guard(); select tests.ok(true, 'session portable active acceptée');
select set_config('request.jwt.claims', '', false);
select tests.login((select a from u));
select public.portable_device_revoke((select id from dv));
select tests.logout();
select set_config('request.jwt.claims', '{"session_id":"11111111-2222-3333-4444-555555555555"}', false);
select tests.throws($$select private.portable_guard()$$, 'session d''un appareil révoqué refusée', '42501');
select set_config('request.jwt.claims', '{"session_id":"99999999-2222-3333-4444-555555555555"}', false);
select private.portable_guard(); select tests.ok(true, 'session ordinaire non concernée');
select set_config('request.jwt.claims', '', false);
select tests.ok((select count(*) from public.audit_log where action in ('portable_code_create', 'portable_device_pair', 'portable_device_revoke')) >= 4, 'tout est journalisé');
