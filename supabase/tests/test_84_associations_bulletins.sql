-- Associations : semaine en cours et bulletin financier hebdomadaire
create temp table u as select tests.create_user('Agent bulletins', '100000000000000121') as mgr,
  tests.create_user('Président bulletins', '100000000000000122') as pres, tests.create_user('Curieux bulletins', '100000000000000123') as other;
grant select on u to authenticated;
select tests.approve((select mgr from u), array['associations.manage']);
create temp table k(name text primary key, id uuid, t timestamptz); grant all on k to authenticated;
insert into k(name, t) values ('w0', private.assoc_week_start(now()));
insert into k(name, t) values ('w1', private.assoc_week_start((select t from k where name = 'w0') - interval '4 days'));
insert into k(name, t) values ('w2', private.assoc_week_start((select t from k where name = 'w1') - interval '4 days'));

select tests.login((select mgr from u));
insert into k(name, id) select 'a', public.association_create('Bulletins & Cie', null, null, '100000000000000122', 'Paul PRÉSIDENT');
select tests.logout();

-- Historique de trois semaines (inséré directement, comme s'il avait été saisi à l'époque)
update public.associations set created_at = (select t from k where name = 'w2') - interval '3 days' where id = (select id from k where name = 'a');
alter table public.association_entries disable trigger association_entries_week;
insert into public.association_entries(association_id, ref, kind, amount, occurred_at, label, cancelled_at, cancel_reason)
select (select id from k where name = 'a'), r, kd, amt, (select t from k where name = w) + off, lbl, can, case when can is not null then 'Erreur' end
from (values
  ('T84-1', 'cotisation', 1000::bigint, 'w2', interval '1 day', 'Cotisation', null::timestamptz),
  ('T84-2', 'depense', 300, 'w2', interval '2 days', 'Achat annulé plus tard', (select t from k where name = 'w1') + interval '1 day'),
  ('T84-3', 'don', 5000, 'w1', interval '1 day', 'Don', null),
  ('T84-4', 'depense', 200, 'w1', interval '2 days', 'Erreur annulée dans la semaine', (select t from k where name = 'w1') + interval '3 days'),
  ('T84-5', 'recette', 700, 'w1', interval '3 days', 'Buvette annulée cette semaine', now())
) v(r, kd, amt, w, off, lbl, can);
alter table public.association_entries enable trigger association_entries_week;

select tests.login((select pres from u));
select tests.ok(public.association_bulletins_sync((select id from k where name = 'a')) = 3, 'bulletins émis pour les trois semaines écoulées');
select tests.ok(public.association_bulletins_sync((select id from k where name = 'a')) = 0, 'émission idempotente');
select tests.ok((select count(*) from public.association_bulletins where association_id = (select id from k where name = 'a')) = 3, 'trois bulletins visibles par le bureau');
select tests.ok((select ref like 'AB-%' and period ~ '^\d{4}-S\d{2}$' and solde_fin = 0 and entrees = 0 from public.association_bulletins
  where period_start = private.assoc_week_start((select t from k where name = 'w2') - interval '3 days')), 'semaine de création sans opération : bulletin à zéro');
select tests.ok((select solde_debut = 0 and entrees = 1000 and depenses = 300 and regularisations = 0 and solde_fin = 700
  from public.association_bulletins where period_start = (select t from k where name = 'w2')), 'S-2 : arrêtée à la fin de la semaine (dépense encore valide)');
select tests.ok((select solde_debut = 700 and entrees = 5700 and depenses = 0 and regularisations = 300 and solde_fin = 6700
  from public.association_bulletins where period_start = (select t from k where name = 'w1')), 'S-1 : annulation d''une semaine close en régularisation, annulation interne exclue');
select tests.ok((select jsonb_array_length(data->'operations') = 3 and jsonb_array_length(data->'regularisations_detail') = 1
  and (select bool_or((o->>'cancelled')::boolean) from jsonb_array_elements(data->'operations') o where o->>'ref' = 'T84-4')
  and not (select bool_or((o->>'cancelled')::boolean) from jsonb_array_elements(data->'operations') o where o->>'ref' = 'T84-5')
  and (data->'par_type'->'don'->>'total')::bigint = 5000
  from public.association_bulletins where period_start = (select t from k where name = 'w1')), 'détail : opérations, annulations et totaux par type');
select tests.ok((select (c->>'solde_debut')::bigint = 6700 and (c->>'regularisations')::bigint = -700 and (c->>'solde_fin')::bigint = 6000
  from public.association_week_current((select id from k where name = 'a')) c), 'semaine en cours : solde = soldes chaînés des bulletins');
select tests.ok((select (public.association_week_current((select id from k where name = 'a'))->>'solde_fin')::bigint
  = sum(private.assoc_signed(kind, amount)) from public.association_entries where association_id = (select id from k where name = 'a') and cancelled_at is null),
  'solde de la semaine = solde réel du journal');
select tests.throws($$select public.association_entry_add((select id from k where name = 'a'), 'don', 10, (select t from k where name = 'w0') - interval '1 minute', 'Don', 'Jean DUPONT', null, null, '555-0199')$$,
  'semaine close : antidatage refusé', '22023');
select tests.ok(public.association_entry_add((select id from k where name = 'a'), 'don', 10, now(), 'Don', 'Jean DUPONT', null, null, '555-0199') is not null, 'saisie dans la semaine en cours');
select tests.throws($$insert into public.association_bulletins(association_id, ref, period, period_start, period_end, solde_debut, entrees, depenses, regularisations, solde_fin, data)
  values ((select id from k where name = 'a'), 'AB-X', '2026-S01', now(), now(), 0, 0, 0, 0, 0, '{}')$$, 'pas d''écriture directe de bulletin', '42501');
select tests.logout();

select tests.login((select other from u));
select tests.throws($$select public.association_bulletins_sync((select id from k where name = 'a'))$$, 'hors bureau : émission refusée', '42501');
select tests.throws($$select public.association_week_current((select id from k where name = 'a'))$$, 'hors bureau : aperçu refusé', '42501');
select tests.ok(public.association_bulletins_sync() = 0 and (select count(*) from public.association_bulletins) = 0, 'hors bureau : aucun bulletin visible');
select tests.logout();

select tests.login((select mgr from u));
select tests.ok((select count(*) from public.association_bulletins where association_id = (select id from k where name = 'a')) = 3, 'la Préfecture consulte les bulletins');
select tests.logout();

select tests.throws($$update public.association_bulletins set solde_fin = 0 where association_id = (select id from k where name = 'a')$$, 'bulletin émis non modifiable', '42501');
select tests.throws($$delete from public.association_bulletins where association_id = (select id from k where name = 'a')$$, 'bulletin émis non supprimable', '42501');
select tests.ok(private.assoc_next_week('2026-03-23 00:00+01') = '2026-03-30 00:00+02' and private.assoc_next_week('2026-10-19 00:00+02') = '2026-10-26 00:00+01',
  'semaines calées sur l''heure de Paris (changements d''heure)');
