-- Bulletin : total à régler (impôt + échéances + sommes dues) et collecte du convoyeur répartie
create function tests.ord88(p_company uuid) returns public.convoy_orders language sql security definer set search_path = '' as $$
  select * from public.convoy_orders where company_id = p_company and direction = 'recuperer' and status <> 'annule' order by created_at desc, id limit 1 $$;
create function tests.pen88(p uuid) returns public.company_penalties language sql security definer set search_path = '' as $$ select * from public.company_penalties where id = p $$;
create function tests.assess88(p uuid) returns public.tax_assessments language sql security definer set search_path = '' as $$
  select * from public.tax_assessments where declaration_id = p order by version desc limit 1 $$;
create function tests.pass88(p uuid) returns void language sql security definer set search_path = '' as $$
  update public.convoy_orders set status = 'effectue', passage_amount = amount, passage_at = now() where id = p $$;
grant execute on function tests.ord88(uuid), tests.pen88(uuid), tests.assess88(uuid), tests.pass88(uuid) to authenticated;
create temp table u88 as select tests.create_user('Fisc', '100000000000000188') as fisc, tests.create_user('Patron', '500000000000000188') as boss,
  tests.create_user('Convoyeur', '500000000000000189') as convoy;
grant select on u88 to authenticated;
select tests.approve((select fisc from u88), array['companies.manage', 'finance.declarations', 'finance.read', 'finance.payments', 'convoy.manage']);
create temp table k88(c uuid, v uuid, p text, d uuid, s1 uuid, s2 uuid, s3 uuid, s4 uuid, o uuid, dep uuid, x bigint); grant all on k88 to authenticated;

select tests.login((select fisc from u88));
insert into k88(c, v, p) select public.company_create('Collecte SA', 'Garage', '500000000000000188', 'Jean COLLECTE', 'aucune', null, 't'),
  public.company_create('Fonds Sûrs', 'Convoyage de fonds', '500000000000000189', 'Marc FONDS', 'aucune', null, 't'), private.period_of(now());
select public.convoy_designate((select v from k88), true, 'Contrat');
update k88 set s1 = public.company_due_create((select c from k88), 'redevance', 'Redevance terrasse', 5000, (now() at time zone 'Europe/Paris')::date, null, 'Terrasse');
update k88 set s2 = public.company_due_create((select c from k88), 'frais', 'Frais lointains', 800, (now() at time zone 'Europe/Paris')::date + 30, null, 'Plus tard');
update k88 set s3 = public.company_due_create((select c from k88), 'rappel', 'Rappel 2025', 12000, null, null, 'Rappel');
update k88 set s4 = public.company_due_create((select c from k88), 'frais', 'Frais de dossier', 300, null, null, 'Dossier');
select public.payment_plan_create((select c from k88), null, (select s3 from k88),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 20, 'amount', 6000)), 'Accord');
select tests.ok(jsonb_array_length(public.company_amounts_to_settle((select c from k88))) = 3, 'à régler sous 7 jours : somme, échéance, frais (pas la somme lointaine)');
select tests.logout();

-- Bulletin émis : le total à régler est figé, la collecte porte sur le total
select tests.login((select boss from u88));
update k88 set d = public.declaration_submit((select c from k88), private.period_add((select p from k88), -1), 500000, 50000, '[]', 'Jean COLLECTE', null, false, null, null);
select tests.throws($$select public.company_amounts_to_settle((select v from k88))$$, 'pas les sommes d''une autre entreprise', '42501');
select tests.logout();
select tests.login((select fisc from u88));
select public.declaration_review((select d from k88), true);
update k88 set x = (select amount from tests.assess88((select d from k88))), o = (select id from tests.ord88((select c from k88)));
select tests.ok((select (snapshot -> 'aRegler' ->> 'impot')::bigint = amount and (snapshot -> 'aRegler' ->> 'autresTotal')::bigint = 11300
  and (snapshot -> 'aRegler' ->> 'total')::bigint = amount + 11300 and jsonb_array_length(snapshot -> 'aRegler' -> 'autres') = 3
  from tests.assess88((select d from k88))), 'bulletin : impôt + 11 300 € d''autres sommes = total à régler');
select tests.ok((select snapshot -> 'aRegler' -> 'autres' @> jsonb_build_array(jsonb_build_object('type', 'echeance', 'rank', 1, 'amount', 6000))
  from tests.assess88((select d from k88))), 'le versement d''échéancier échu figure sur le bulletin');
select tests.ok((select amount = (select x from k88) + 11300 and jsonb_array_length(allocations) = 4 and allocations -> 0 ->> 'type' = 'impot'
  and label like 'Bulletin d''imposition%+%' from tests.ord88((select c from k88))), 'collecte du convoyeur au total, répartie en 4 lignes');
select tests.ok(jsonb_array_length(public.company_amounts_to_settle((select c from k88))) = 0, 'rien de compté deux fois tant que la collecte est en cours');

-- Frais payés au guichet : retirés de la collecte
select public.payment_record((select c from k88), null, (select s4 from k88), 300, 'virement', null, 'k88-s4');
select tests.ok((select amount = (select x from k88) + 11000 and jsonb_array_length(allocations) = 3 from tests.ord88((select c from k88))), 'somme réglée au guichet retirée de la collecte');
-- Échéancier accordé sur la redevance : retirée de la collecte
select public.payment_plan_create((select c from k88), null, (select s1 from k88),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date, 'amount', 2500), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 2500)), 'Étalement');
select tests.ok((select id = (select o from k88) and amount = (select x from k88) + 6000 and jsonb_array_length(allocations) = 2 from tests.ord88((select c from k88))),
  'échéancier accordé : montant de la collecte ajusté');
select tests.logout();

-- Passage puis dépôt : la somme est répartie sur l'impôt et le versement
select tests.pass88((select o from k88));
select tests.login((select convoy from u88));
update k88 set dep = public.convoy_deposit_create((select v from k88), now() + interval '1 day');
select tests.logout();
select tests.login((select fisc from u88));
select public.convoy_deposit_receive((select dep from k88), (select x from k88) + 6000);
select tests.ok((select status = 'payee' from tests.assess88((select d from k88))), 'bulletin payé');
select tests.ok((select count(*) = 2 and sum(amount) = (select x from k88) + 6000 from public.company_payments where company_id = (select c from k88) and method = 'convoyeur'),
  'deux paiements : impôt et versement');
select tests.ok((select sum(amount) from public.company_payments where penalty_id = (select s3 from k88)) = 6000, 'le versement est imputé sur la somme sous échéancier');
select tests.ok((select status = 'due' from tests.pen88((select s3 from k88))), 'la somme sous échéancier reste due pour le reste');
select tests.ok((public.company_amounts_to_settle((select c from k88)) -> 0 ->> 'type') = 'echeance'
  and jsonb_array_length(public.company_amounts_to_settle((select c from k88))) = 1, 'reste : le 1er versement de la redevance');
select tests.logout();

