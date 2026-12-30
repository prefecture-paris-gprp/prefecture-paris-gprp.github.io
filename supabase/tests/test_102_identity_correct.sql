-- Identité citoyenne corrigée à la main par un agent
create temp table u as select tests.create_user('Citoyen Lu', '500000000000000191') as a, tests.create_user('Autre Citoyen', '500000000000000192') as b,
  tests.create_user('Agent Identites', '100000000000000191') as boss;
grant select on u to authenticated;
select tests.approve((select boss from u), array['citizens.identities']);
insert into storage.buckets(id, name, public) values ('citizen-ids', 'citizen-ids', false) on conflict do nothing;
insert into storage.objects(bucket_id, name) select 'citizen-ids', x::text || '/11111111-1111-1111-1111-111111111111.png' from unnest(array[(select a from u), (select b from u)]) x;
create temp table f as select '{"last_name":"FERRAULT","first_name":"Maxence","birth_date":"2000-04-07","sex":"M","nationality":"Français","height_cm":"185","id_number":"NJOW833MA"}'::jsonb as v;
grant select on f to authenticated;

select tests.login((select a from u));
select public.citizen_identity_submit((select v from f), (select v from f), '{}', (select a from u)::text || '/11111111-1111-1111-1111-111111111111.png');
select tests.throws($$select public.citizen_identity_correct((select a from u), (select v from f))$$, 'le citoyen ne peut pas corriger lui-même après envoi', '42501');
select tests.logout();
select tests.login((select b from u));
select public.citizen_identity_submit((select v || '{"id_number":"ZZ123456","last_name":"AUTRE"}' from f), (select v || '{"id_number":"ZZ123456","last_name":"AUTRE"}' from f), '{}', (select b from u)::text || '/11111111-1111-1111-1111-111111111111.png');
select tests.logout();

select tests.login((select boss from u));
select public.citizen_identity_correct((select a from u), (select v || '{"id_number":"NJ0W833MA","first_name":"Maxence"}' from f), 'O lu au lieu de 0');
select tests.throws($$select public.citizen_identity_correct((select a from u), (select v || '{"id_number":"ZZ123456"}' from f))$$, 'numéro déjà vérifié pour un autre compte', '22023');
select tests.throws($$select public.citizen_identity_correct((select a from u), (select v || '{"birth_date":"2999-01-01"}' from f))$$, 'date invalide', '22023');
select tests.throws($$select public.citizen_identity_correct((select a from u), (select v || '{"last_name":" "}' from f))$$, 'nom obligatoire', '22023');
select tests.logout();
select tests.ok((select id_number = 'NJ0W833MA' and status = 'verifie' and ocr ->> 'id_number' = 'NJOW833MA' from public.citizen_identities where profile_id = (select a from u)), 'numéro corrigé, lecture d''origine conservée');
select tests.ok(exists (select 1 from public.audit_log where action = 'citizen_identity_correct'), 'correction tracée');
