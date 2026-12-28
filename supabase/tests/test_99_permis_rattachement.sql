-- Suppression et rattachement de rétentions
create temp table u99 as select tests.create_user('Dec Rattache', '100000000000000199') as dec, tests.create_user('Ecrit Rattache', '100000000000000299') as wr;
grant select on u99 to authenticated, service_role;
select tests.approve((select dec from u99), array['permis.read', 'permis.write', 'permis.decide']);
select tests.approve((select wr from u99), array['permis.read', 'permis.write']);
create temp table k99(a uuid, b uuid, c uuid); grant all on k99 to authenticated; insert into k99 default values;
select tests.login((select dec from u99));
update k99 set a = public.permis_retention_save(null, '{"holder_name":"Jean A","permit_number":"11AA","locker":"Casier A","infraction":"alcool","facts":"Préfecture"}'),
  b = public.permis_retention_save(null, '{"holder_name":"Jean A","infraction":"alcool","facts":"Gendarme"}'),
  c = public.permis_retention_save(null, '{"holder_name":"Autre","infraction":"alcool","facts":"Erreur"}');
select public.permis_retention_decide((select a from k99), 'suspension', '+50 km/h', 1, 'semaines');
select public.permis_retention_decide((select b from k99), 'annulee', 'Vu, doublon');
select tests.logout();
select tests.login((select wr from u99));
select tests.throws($$select public.permis_retention_delete((select c from k99), 'Erreur de saisie')$$, 'suppression réservée à permis.decide', '42501');
select tests.logout();
select tests.login((select dec from u99));
select tests.throws($$select public.permis_retention_delete((select c from k99), '')$$, 'motif obligatoire', '22023');
select public.permis_retention_delete((select c from k99), 'Erreur de saisie');
select tests.ok(not exists (select 1 from public.permis_retentions where id = (select c from k99)), 'fiche supprimée');
select tests.logout();
select tests.ok(exists (select 1 from public.audit_log where entity_id = (select c from k99)::text and action = 'permis_retention_delete' and before ->> 'facts' = 'Erreur'), 'fiche supprimée conservée dans l''audit');
select tests.login((select dec from u99));
-- Garder la fiche du gendarme (b), supprimer celle de la Préfecture (a), reprendre sa décision
select public.permis_retention_merge((select b from k99), (select a from k99), true);
select tests.ok((select decision = 'suspension' and decision_reasons = '+50 km/h' and locker = 'Casier A' and permit_number = '11AA' from public.permis_retentions where id = (select b from k99)),
  'fiche gardée : reprend la suspension et les informations manquantes');
select tests.ok(not exists (select 1 from public.permis_retentions where id = (select a from k99)), 'l''autre fiche est supprimée');
select tests.logout();
