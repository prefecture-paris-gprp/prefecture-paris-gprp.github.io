-- Permis de conduire : rétentions, traitement (annulation / suspension), levée
create function tests.pr93(p uuid) returns public.permis_retentions language sql security definer set search_path = '' as $$ select * from public.permis_retentions where id = p $$;
grant execute on function tests.pr93(uuid) to authenticated;
create temp table u93 as select tests.create_user('Saisie', '100000000000000193') as saisie, tests.create_user('Decideur', '100000000000000293') as dec,
  tests.create_user('Autre', '100000000000000393') as autre;
grant select on u93 to authenticated;
select tests.approve((select saisie from u93), array['permis.write']);
select tests.approve((select dec from u93), array['permis.read', 'permis.decide']);
select tests.approve((select autre from u93), array[]::text[]);
create temp table k93(a uuid, b uuid); grant all on k93 to authenticated;

select tests.login((select autre from u93));
select tests.throws($$select public.permis_retention_save(null, '{"holder_name":"Jean TEST","facts":"Alcoolémie","infraction":"alcool"}')$$, 'saisie réservée', '42501');
select tests.ok((select count(*) from public.permis_retentions) = 0, 'sans permission, aucune rétention visible');
select tests.logout();

select tests.login((select saisie from u93));
select tests.throws($$select public.permis_retention_save(null, '{"holder_name":"","facts":"x x x"}')$$, 'nom obligatoire', '22023');
select tests.throws($$select public.permis_retention_save(null, '{"holder_name":"Jean TEST","facts":"x x x","infraction":"vol"}')$$, 'infraction inconnue', '22023');
insert into k93(a) select public.permis_retention_save(null, '{"holder_name":"Jean TEST","facts":"Alcoolémie 0,9 g/l","infraction":"alcool","service":"Police nationale","place":"Vinewood","locker":"Casier B-12","photo_path":"0a1b2c3d-0000-4000-8000-000000000001.jpg"}');
select tests.ok((tests.pr93((select a from k93))).status = 'en_attente' and (tests.pr93((select a from k93))).ref like 'PC-%', 'rétention saisie en attente');
select tests.ok((tests.pr93((select a from k93))).locker = 'Casier B-12' and (tests.pr93((select a from k93))).photo_path like '%.jpg', 'casier et photo du permis enregistrés');
select tests.throws($$select public.permis_retention_save(null, '{"holder_name":"Jean TEST","facts":"x x x","photo_path":"../autre.png"}')$$, 'chemin de photo refusé', '22023');
update k93 set b = public.permis_retention_save(null, '{"holder_name":"Marie TEST","facts":"Grand excès de vitesse","infraction":"exces_vitesse"}');
select public.permis_retention_save((select a from k93), '{"holder_name":"Jean TEST","facts":"Alcoolémie 1,1 g/l","infraction":"alcool"}');
select tests.ok((tests.pr93((select a from k93))).facts = 'Alcoolémie 1,1 g/l', 'correction possible tant qu''elle est en attente');
select tests.throws($$select public.permis_retention_decide((select a from k93), 'annulee', 'Erreur')$$, 'traitement réservé', '42501');
select tests.logout();

select tests.login((select dec from u93));
select tests.ok((select count(*) from public.permis_retentions) = 2, 'les décideurs voient les rétentions');
select tests.throws($$select public.permis_retention_decide((select a from k93), 'suspension', '  ', 3, 'mois')$$, 'motifs obligatoires', '22023');
select tests.throws($$select public.permis_retention_decide((select a from k93), 'suspension', 'Alcool', null, 'mois')$$, 'durée obligatoire', '22023');
select tests.throws($$select public.permis_retention_decide((select a from k93), 'suspension', 'Alcool', 3, 'ans')$$, 'unité inconnue', '22023');
select public.permis_retention_decide((select a from k93), 'suspension', 'Conduite sous alcool, récidive', 3, 'mois', null);
select tests.ok((select status = 'traitee' and decision = 'suspension' and suspension_end = retained_at + interval '3 months' and decided_by_name is not null
  from tests.pr93((select a from k93))), 'suspension de 3 mois à compter de la rétention, rétention traitée');
select tests.throws($$select public.permis_retention_decide((select a from k93), 'annulee', 'x x x')$$, 'déjà traitée', '22023');
select public.permis_retention_decide((select b from k93), 'annulee', 'Cinémomètre non homologué');
select tests.ok((select status = 'traitee' and decision = 'annulee' and suspension_end is null from tests.pr93((select b from k93))), 'rétention annulée, traitée');
select tests.throws($$select public.permis_suspension_lift((select b from k93), 'x')$$, 'pas de levée sans suspension', 'P0002');
select public.permis_suspension_lift((select a from k93), 'Décision du tribunal');
select tests.ok((tests.pr93((select a from k93))).lifted_at is not null, 'suspension levée');
select tests.throws($$select public.permis_suspension_lift((select a from k93), 'encore')$$, 'levée une seule fois', '22023');
select tests.logout();

select tests.login((select saisie from u93));
select tests.throws($$select public.permis_retention_save((select a from k93), '{"holder_name":"Jean TEST","facts":"modif","infraction":"alcool"}')$$, 'traitée : plus modifiable', '22023');
select tests.ok((select count(*) from public.permis_retentions) = 2, 'la saisie voit aussi les rétentions');
delete from public.permis_retentions;
select tests.ok((select count(*) from public.permis_retentions) = 2, 'aucune suppression possible');
select tests.logout();

-- Code du casier
select tests.login((select autre from u93));
select tests.throws($$select public.permis_casier_code()$$, 'code du casier caché sans accès', '42501');
select tests.logout();
select tests.login((select saisie from u93));
select tests.ok(public.permis_casier_code() is null, 'aucun code par défaut');
select tests.throws($$select public.permis_casier_code_save('1234')$$, 'seuls les décideurs changent le code', '42501');
select tests.logout();
select tests.login((select dec from u93));
select public.permis_casier_code_save(' 1234 ');
select tests.ok(public.permis_casier_code() = '1234', 'code enregistré');
select tests.logout();
select tests.login((select saisie from u93));
select tests.ok(public.permis_casier_code() = '1234', 'code visible par la saisie');
select tests.logout();
