-- Historique par personne des rétentions et suspensions
create temp table u as select tests.create_user('Chef Hist', '100000000000000601') as chef, tests.create_user('Gendarme Hist', '100000000000000602') as gd,
  tests.create_user('Civil Hist', '100000000000000603') as civ;
grant select on u to authenticated;
select tests.approve((select chef from u), array['permis.write', 'permis.decide']);
select tests.approve((select gd from u)); select tests.approve((select civ from u));
update public.profiles set discord_roles = array['990000000000000606'] where id = (select gd from u);
select tests.login((select chef from u));
select public.permis_depot_config_save('123456789012', array['990000000000000606']);
create temp table k as select
  public.permis_retention_save(null, '{"holder_name":"Lucien HISTORIQUE","permit_number":"AB-123-99","facts":"Alcoolémie au volant","infraction":"alcool"}') a,
  public.permis_retention_save(null, '{"holder_name":"Lucien Historique","permit_number":"AB12399","facts":"Grand excès","infraction":"exces_vitesse"}') b,
  public.permis_retention_save(null, '{"holder_name":"Autre PERSONNE","facts":"Refus","infraction":"refus_obtemperer"}') c;
grant select on k to authenticated;
select public.permis_retention_decide((select a from k), 'suspension', 'Alcool', 7, 'jours');
select tests.logout();
select tests.login((select gd from u));
select tests.ok((select count(*) from public.permis_historique('historique')) = 2, 'rôle rétentions : deux fiches pour la personne');
select tests.ok((select count(*) from public.permis_historique('ab 12399')) = 2, 'recherche par numéro de permis normalisé');
select tests.ok((select count(*) from public.permis_historique('historique') where decision = 'suspension') = 1, 'suspension visible');
select tests.throws($$select * from public.permis_historique('h')$$, 'recherche trop courte refusée', '22023');
select tests.logout();
select tests.login((select civ from u));
select tests.throws($$select * from public.permis_historique('historique')$$, 'sans rôle : refusé', '42501');
select tests.logout();
-- Annulation du permis avec interdiction de conduire
select tests.login((select chef from u));
select public.permis_retention_decide((select b from k), 'annulation', 'Récidive grave', 6, 'mois');
select tests.ok((select decision = 'annulation' and suspension_end > suspension_start from public.permis_retentions where id = (select b from k)), 'annulation avec interdiction enregistrée');
select tests.throws($$select public.permis_retention_decide((select c from k), 'annulation', 'Sans durée')$$, 'annulation : durée obligatoire', '22023');
select tests.ok(exists (select 1 from public.permis_suspensions_en_cours() where id = (select b from k) and decision = 'annulation'), 'interdiction en cours listée');
select public.permis_suspension_lift((select b from k), 'Grâce');
select tests.ok(not exists (select 1 from public.permis_suspensions_en_cours() where id = (select b from k)), 'interdiction levée : plus listée');
select tests.logout();
-- Modification de la sanction
select tests.login((select chef from u));
select tests.throws($$select public.permis_retention_modify((select c from k), 'suspension', 'x x x', 1, 'jours', null, 'Erreur')$$, 'fiche non traitée : pas de modification', '22023');
select tests.throws($$select public.permis_retention_modify((select a from k), 'suspension', 'Alcool', 3, 'semaines', null, '')$$, 'motif de modification obligatoire', '22023');
select public.permis_retention_modify((select a from k), 'suspension', 'Alcool', 3, 'semaines', null, 'Récidive constatée');
select tests.ok((select suspension_amount = 3 and suspension_end = suspension_start + interval '21 days' and modify_reason = 'Récidive constatée' from public.permis_retentions where id = (select a from k)), 'durée modifiée, début conservé');
select public.permis_retention_modify((select b from k), 'annulee', 'Vice de procédure', null, null, null, 'Recours accepté');
select tests.ok((select decision = 'annulee' and suspension_end is null and lifted_at is null from public.permis_retentions where id = (select b from k)), 'sanction remplacée par une annulation de rétention');
select tests.logout();
select tests.login((select gd from u));
select tests.throws($$select public.permis_retention_modify((select a from k), 'annulee', 'x x x', null, null, null, 'y y y')$$, 'réservé à permis.decide', '42501');
select tests.logout();
