-- Doublons de rétention de permis : rattachement et suivi de la décision
create temp table u97 as select tests.create_user('Dec Doublon', '100000000000000197') as dec, tests.create_user('Gendarme Doublon', '700000000000000197') as cop;
grant select on u97 to authenticated, service_role;
select tests.approve((select dec from u97), array['permis.read', 'permis.write', 'permis.decide']);
select tests.approve((select cop from u97), array[]::text[]);
create temp table k97(main uuid, dup uuid, auto uuid, other uuid); grant all on k97 to authenticated, service_role; insert into k97 default values;

select tests.login((select dec from u97));
select public.permis_depot_config_save('123456789097', array['990000000000000197']);
update k97 set main = public.permis_retention_save(null, '{"holder_name":"Tony GARCIA","permit_number":"32YR98071","infraction":"exces_vitesse","facts":"Grand excès de vitesse"}');
select public.permis_retention_decide((select main from k97), 'suspension', 'Excès de vitesse', 1, 'semaines');
select tests.logout();
set local role service_role;
select public.discord_roles_store((select cop from u97), '700000000000000197', array['990000000000000197']);
reset role;

-- Dépôt d'un permis déjà suspendu : rattaché automatiquement
select tests.login((select cop from u97));
update k97 set auto = public.permis_depot_create('{"motif":"retention","holder_name":"Tony GARCIA","permit_number":"32 yr 98071","infraction":"exces_vitesse","facts":"Vitesse"}');
select tests.ok((select merged_into = (select main from k97) and status = 'traitee' and decision = 'suspension' and merged_ref is not null from public.permis_retentions where id = (select auto from k97)),
  'même n° de permis : dépôt rattaché, le déclarant voit la suspension');
update k97 set other = public.permis_depot_create('{"motif":"retention","holder_name":"Massimo DE ROSSI","infraction":"exces_vitesse","facts":"Vitesse"}');
select tests.ok((select merged_into is null and status = 'en_attente' from public.permis_retentions where id = (select other from k97)), 'sans n° de permis connu : fiche normale');
select tests.logout();

select tests.login((select dec from u97));
-- Doublon déjà décidé séparément : rassemblé à la main
update k97 set dup = public.permis_retention_save(null, '{"holder_name":"Tony Garcia","infraction":"exces_vitesse","facts":"Doublon"}');
select public.permis_retention_decide((select dup from k97), 'annulee', 'Doublon');
select public.permis_merge((select dup from k97), (select main from k97));
select tests.ok((select decision = 'suspension' and suspension_end = (select suspension_end from public.permis_retentions where id = (select main from k97))
  from public.permis_retentions where id = (select dup from k97)), 'doublon rassemblé : reprend la suspension de la fiche principale');
select tests.throws($$select public.permis_retention_decide((select dup from k97), 'annulee', 'x')$$, 'une fiche rattachée ne se décide plus', '22023');
select tests.throws($$select public.permis_merge((select main from k97), (select dup from k97))$$, 'pas de rattachement à une fiche rattachée', '22023');
-- La levée de la suspension principale suit sur les fiches rattachées
select public.permis_suspension_lift((select main from k97), 'Fin anticipée');
select tests.ok((select count(*) = 2 from public.permis_retentions where merged_into = (select main from k97) and lifted_at is not null), 'levée recopiée sur les fiches rattachées');
-- La réception physique d'un dépôt rattaché reste possible
select public.permis_depot_receive((select auto from k97), 'Casier C1');
select tests.ok((select received_at is not null from public.permis_retentions where id = (select auto from k97)), 'dépôt rattaché récupéré dans la boîte');
select public.permis_unmerge((select dup from k97));
select tests.ok((select merged_into is null from public.permis_retentions where id = (select dup from k97)), 'rattachement annulable');
select tests.logout();
select tests.login((select cop from u97));
select tests.throws($$select public.permis_merge((select other from k97), (select main from k97))$$, 'rassembler réservé à la Préfecture', '42501');
select tests.logout();
