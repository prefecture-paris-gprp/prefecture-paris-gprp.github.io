-- Semaine déclarée propre à chaque entreprise (ex. vendredi → jeudi), déclaration toujours le dimanche
create function tests.decl89(p uuid) returns public.tax_declarations language sql security definer set search_path = '' as $$ select * from public.tax_declarations where id = p $$;
create function tests.charge89(p uuid) returns public.company_charges language sql security definer set search_path = '' as $$ select * from public.company_charges where id = p $$;
grant execute on function tests.decl89(uuid), tests.charge89(uuid) to authenticated;
create temp table u89 as select tests.create_user('Fisc', '100000000000000189') as fisc, tests.create_user('Patron', '500000000000000289') as boss;
grant select on u89 to authenticated;
select tests.approve((select fisc from u89), array['companies.manage', 'finance.declarations', 'finance.read']);
create temp table k89(c uuid, p text, d1 uuid, d2 uuid, d3 uuid, ch uuid); grant all on k89 to authenticated;

select tests.ok(private.period_end_for('2026-S52', 1) = date '2026-12-27' and private.period_end_for('2026-S52', 5) = date '2026-12-24'
  and private.period_end_for('2026-S52', 7) = date '2026-12-26' and private.period_end_for('2026-S52', 2) = date '2026-12-21', 'fin de période selon le jour de début');
select tests.login((select fisc from u89));
insert into k89(c, p) select public.company_create('Semaine SA', 'Garage', '500000000000000289', 'Jean SEMAINE', 'aucune', null, 't'), private.period_of(now());
select tests.ok(private.company_period_of_date((select c from k89), date '2026-12-18') = '2026-S51', 'lundi → dimanche : vendredi 18/12 en S51');
select tests.throws($$select public.company_set_week_start((select c from k89), 8, 'x')$$, 'jour invalide refusé', '22023');
select public.company_set_week_start((select c from k89), 5, 'Semaine du vendredi au jeudi');
select tests.ok((select week_start from public.companies where id = (select c from k89)) = 5, 'semaine du vendredi au jeudi enregistrée');
select tests.ok(private.company_period_of_date((select c from k89), date '2026-12-18') = '2026-S52'
  and private.company_period_of_date((select c from k89), date '2026-12-24') = '2026-S52'
  and private.company_period_of_date((select c from k89), date '2026-12-25') = '2026-S53', 'vendredi → jeudi : du 18/12 au 24/12 = période déclarée le dimanche 27/12');
select tests.logout();
select tests.login((select boss from u89));
select tests.throws($$select public.company_set_week_start((select c from k89), 1, 'x')$$, 'l''entreprise ne change pas sa semaine', '42501');
update k89 set d1 = public.declaration_submit((select c from k89), private.period_add((select p from k89), -2), 100000, 0, '[]', 'Jean SEMAINE', null, false, null, null);
select tests.ok((select period_start = private.period_monday(period) - 3 and period_end = private.period_monday(period) + 3 and extract(isodow from period_start) = 5
  from tests.decl89((select d1 from k89))), 'déclaration : dates figées du vendredi au jeudi');
select tests.logout();
select tests.login((select fisc from u89));
select public.company_set_week_start((select c from k89), 1, 'Retour au lundi');
select tests.ok((select extract(isodow from period_start) = 5 from tests.decl89((select d1 from k89))), 'changer la semaine ne modifie pas les déclarations déposées');
select tests.logout();
select tests.login((select boss from u89));
update k89 set d2 = public.declaration_submit((select c from k89), private.period_add((select p from k89), -2), 120000, 0, '[]', 'Jean SEMAINE', null, false, (select d1 from k89), null);
select tests.ok((select period_start = (select period_start from tests.decl89((select d1 from k89))) from tests.decl89((select d2 from k89))), 'la rectificative garde les dates d''origine');
update k89 set d3 = public.declaration_submit((select c from k89), private.period_add((select p from k89), -3), 100000, 0, '[]', 'Jean SEMAINE', null, false, null, null);
select tests.ok((select period_start = private.period_monday(period) and period_end = period_start + 6 from tests.decl89((select d3 from k89))), 'nouvelle déclaration : lundi → dimanche');
select tests.logout();
