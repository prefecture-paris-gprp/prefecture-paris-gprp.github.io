-- Sommes dues et échéanciers de paiement
create function tests.pen87(p uuid) returns public.company_penalties language sql security definer set search_path = '' as $$ select * from public.company_penalties where id = p $$;
create function tests.assess87(p uuid) returns public.tax_assessments language sql security definer set search_path = '' as $$ select * from public.tax_assessments where declaration_id = p and status in ('a_payer', 'payee') $$;
create function tests.plan87(p_company uuid, p_plan uuid) returns jsonb language sql security definer set search_path = '' as $$ select x from jsonb_array_elements(public.company_payment_plans(p_company)) x where x ->> 'id' = p_plan::text $$;
create function tests.age87(p uuid, r int) returns void language sql security definer set search_path = '' as $$
  update public.company_payment_plan_items set due_at = now() - interval '1 day' where plan_id = p and rank <= r $$;
grant execute on function tests.age87(uuid, int) to authenticated;
create function tests.outbox87(p_key text) returns text language sql security definer set search_path = '' as $$ select message from public.discord_outbox where idempotency_key = p_key $$;
grant execute on function tests.pen87(uuid), tests.assess87(uuid), tests.plan87(uuid, uuid), tests.outbox87(text) to authenticated;
create temp table u87 as select tests.create_user('Fisc', '100000000000000087') as fisc, tests.create_user('Patron', '500000000000000087') as boss,
  tests.create_user('Autre', '500000000000000088') as other, tests.create_user('Lecteur', '100000000000000088') as reader;
grant select on u87 to authenticated;
select tests.approve((select fisc from u87), array['companies.manage', 'finance.declarations', 'finance.read', 'finance.payments']);
select tests.approve((select reader from u87), array['finance.read']);
create temp table k87(c uuid, c2 uuid, p text, d uuid, a uuid, s uuid, s2 uuid, pl uuid, pl2 uuid); grant all on k87 to authenticated;

select tests.login((select fisc from u87));
insert into k87(c, c2, p) select public.company_create('Dues SA', 'Garage', '500000000000000087', 'Jean DUES', 'aucune', null, 't'),
  public.company_create('Autre SA', 'Garage', '500000000000000088', 'Marc AUTRE', 'aucune', null, 't'), private.period_of(now());
select tests.logout();

-- ── Sommes dues ──────────────────────────────────────────────────────────────
select tests.login((select boss from u87));
select tests.throws($$select public.company_due_create((select c from k87), 'redevance', 'Redevance', 1000, null, null, 'x')$$, 'l''entreprise ne crée pas de somme due', '42501');
select tests.logout();
select tests.login((select fisc from u87));
select tests.throws($$select public.company_due_create((select c from k87), 'inconnue', 'Redevance', 1000, null, null, 'x')$$, 'nature inconnue refusée', '22023');
select tests.throws($$select public.company_due_create((select c from k87), 'redevance', 'Redevance', 0, null, null, 'x')$$, 'montant nul refusé', '22023');
select tests.throws($$select public.company_due_create((select c from k87), 'redevance', 'Redevance', 1000, null, null, ' ')$$, 'motif obligatoire', '22023');
select tests.throws($$select public.company_due_create((select c from k87), 'redevance', 'R', 1000, null, null, 'x')$$, 'libellé trop court refusé', '22023');
select tests.throws($$select public.company_due_create((select c from k87), 'redevance', 'Redevance', 1000, (now() at time zone 'Europe/Paris')::date - 2, null, 'x')$$, 'échéance passée refusée', '22023');
update k87 set s = public.company_due_create((select c from k87), 'redevance', 'Redevance d’occupation', 12000, (now() at time zone 'Europe/Paris')::date + 7, null, 'Terrasse du mois');
select tests.ok((select kind = 'redevance' and label = 'Redevance d’occupation' and amount = 12000 and status = 'due'
  and due_at = private.paris_end_of_day((now() at time zone 'Europe/Paris')::date + 7) from tests.pen87((select s from k87))), 'somme due enregistrée avec libellé et échéance');
select tests.ok(tests.outbox87('penalty-' || (select s from k87)) like 'Somme due : Redevance d’occupation —%à régler avant le%',
  'entreprise prévenue sur Discord');
update k87 set s2 = public.company_due_create((select c from k87), 'frais', null, 500, null, null, 'Frais de dossier');
select tests.ok((select label is null and due_at is null from tests.pen87((select s2 from k87))), 'libellé et échéance facultatifs');
select tests.ok((public.company_tax_overview((select c from k87)) ->> 'amountDue')::bigint = 12500, 'les sommes dues comptent dans le restant dû');

-- ── Échéancier sur une somme due ─────────────────────────────────────────────
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 12000)), 'x')$$, 'au moins deux échéances', '22023');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 5000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 5000)), 'x')$$,
  'total différent du reste refusé', '22023');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 6000)), 'x')$$,
  'dates dans le désordre refusées', '22023');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date - 3, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 6000)), 'x')$$,
  'première échéance passée refusée', '22023');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 6000)), '')$$,
  'motif obligatoire', '22023');
select tests.throws($$select public.payment_plan_create((select c2 from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 6000)), 'x')$$,
  'somme d''une autre entreprise refusée', 'P0002');
-- Un premier versement avant l'échéancier : seul le reste est étalé
select public.payment_record((select c from k87), null, (select s from k87), 3000, 'virement', null, 'k87-1');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 6000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 6000)), 'x')$$,
  'le reste à payer tient compte des paiements', '22023');
update k87 set pl = public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date, 'amount', 3000), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 7, 'amount', 3000),
    jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 14, 'amount', 3000)), 'Difficultés de trésorerie');
select tests.ok((select total = 9000 and paid_before = 3000 from public.company_payment_plans where id = (select pl from k87)), 'échéancier du reste (9 000 €)');
select tests.ok((select count(*) = 3 from public.company_payment_plan_items where plan_id = (select pl from k87)), 'trois échéances');
select tests.ok(tests.outbox87('plan-' || (select pl from k87)) like '%3 versements%', 'échéancier annoncé');
select tests.throws($$select public.payment_plan_create((select c from k87), null, (select s from k87),
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', 4500), jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', 4500)), 'x')$$,
  'un seul échéancier en cours', '23505');
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) ->> 'state') = 'en_cours', 'échéancier en cours');
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) -> 'next' ->> 'rank') = '1', 'prochaine échéance : la première');
-- Paiements : imputés dans l'ordre des échéances
select public.payment_record((select c from k87), null, (select s from k87), 4000, 'virement', null, 'k87-2');
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) -> 'items' -> 0 ->> 'state') = 'payee', '1re échéance réglée');
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) -> 'items' -> 1 ->> 'state') = 'partielle', '2e échéance partiellement réglée');
select tests.ok((select (tests.plan87((select c from k87), (select pl from k87)) -> 'items' -> 1 ->> 'paye')::int) = 1000, 'part payée de la 2e échéance');
select tests.ok((select (tests.plan87((select c from k87), (select pl from k87)) ->> 'reste')::int) = 5000, 'reste à payer');
select tests.ok((select (tests.plan87((select c from k87), (select pl from k87)) -> 'next' ->> 'reste')::int) = 2000, 'reste de la prochaine échéance');
-- Échéance dépassée
select tests.age87((select pl from k87), 2);
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) ->> 'state') = 'en_retard', 'échéancier en retard');
select tests.ok((select (tests.plan87((select c from k87), (select pl from k87)) ->> 'late')::int) = 2000, 'montant en retard');
select public.payment_record((select c from k87), null, (select s from k87), 5000, 'virement', null, 'k87-3');
select tests.ok((select status from tests.pen87((select s from k87))) = 'payee', 'somme due soldée');
select tests.ok((select tests.plan87((select c from k87), (select pl from k87)) ->> 'state') = 'termine', 'échéancier terminé');
select tests.logout();

-- ── Échéancier sur un bulletin d'imposition ──────────────────────────────────
select tests.login((select boss from u87));
update k87 set d = public.declaration_submit((select c from k87), private.period_add((select p from k87), -1), 900000, 0, '[]', 'Jean DUES', null, false, null, null);
select tests.logout();
select tests.login((select fisc from u87));
select public.declaration_review((select d from k87), true);
update k87 set a = (select id from tests.assess87((select d from k87)));
select tests.ok((select amount > 0 from tests.assess87((select d from k87))), 'bulletin émis');
update k87 set pl2 = public.payment_plan_create((select c from k87), (select a from k87), null,
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 1, 'amount', (select amount from tests.assess87((select d from k87))) / 2),
    jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 8, 'amount', (select amount - amount / 2 from tests.assess87((select d from k87))))), 'Accord');
select tests.ok((select count(*) = 1 from public.company_payment_plans where assessment_id = (select a from k87) and cancelled_at is null), 'échéancier sur bulletin');
select tests.logout();
-- L'entreprise voit son échéancier, pas une autre
select tests.login((select boss from u87));
select tests.ok(jsonb_array_length(public.company_payment_plans((select c from k87))) = 2, 'l''entreprise voit ses échéanciers');
select tests.ok((select count(*) = 3 from public.company_payment_plan_items i join public.company_payment_plans p on p.id = i.plan_id where p.id = (select pl from k87)), 'échéances lisibles');
select tests.throws($$select public.payment_plan_cancel((select pl2 from k87), 'x')$$, 'l''entreprise n''annule pas', '42501');
select tests.logout();
select tests.login((select other from u87));
select tests.throws($$select public.company_payment_plans((select c from k87))$$, 'autre entreprise : accès refusé', '42501');
select tests.ok((select count(*) = 0 from public.company_payment_plans where company_id = (select c from k87)), 'autre entreprise : rien en lecture directe');
select tests.logout();
-- Annulation puis nouvel échéancier possible
select tests.login((select fisc from u87));
select tests.throws($$select public.payment_plan_cancel((select pl2 from k87), '')$$, 'motif d''annulation obligatoire', '22023');
select public.payment_plan_cancel((select pl2 from k87), 'Accord rompu');
select tests.ok((select tests.plan87((select c from k87), (select pl2 from k87)) ->> 'state') = 'annule', 'échéancier annulé');
select tests.throws($$select public.payment_plan_cancel((select pl2 from k87), 'encore')$$, 'pas deux fois', 'P0002');
select public.payment_plan_create((select c from k87), (select a from k87), null,
  jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 2, 'amount', (select amount from tests.assess87((select d from k87))) - 1),
    jsonb_build_object('date', (now() at time zone 'Europe/Paris')::date + 9, 'amount', 1)), 'Nouvel accord');
select tests.ok(true, 'nouvel échéancier après annulation');
select tests.logout();
