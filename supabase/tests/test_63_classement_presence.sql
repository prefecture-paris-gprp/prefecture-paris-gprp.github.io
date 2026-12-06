-- Classement des agents les plus présents (heures de service).
create temp table u as select tests.create_user('Agent classement', '100000000000000631') as ag, tests.create_user('Visiteur classement', '100000000000000632') as vis;
grant select on u to authenticated;
select tests.approve((select ag from u)); update public.profiles set grade_id = (select id from public.grades limit 1) where id = (select ag from u);
insert into public.agents(id, first_name, last_name, discord_id, profile_id) values
  ('00000000-0000-0000-0000-000000000631', 'Alice', 'Premiere', '100000000000000631', (select ag from u)),
  ('00000000-0000-0000-0000-000000000632', 'Bruno', 'Second', '100000000000000633', null),
  ('00000000-0000-0000-0000-000000000633', 'Chloe', 'Partie', '100000000000000634', null);
update public.agents set departure_date = current_date - 1 where id = '00000000-0000-0000-0000-000000000633';
insert into public.pay_hours(agent_id, period, hours) values
  ('00000000-0000-0000-0000-000000000631', private.period_add(private.period_of(now()), -1), 20.5),
  ('00000000-0000-0000-0000-000000000632', private.period_add(private.period_of(now()), -1), 30),
  ('00000000-0000-0000-0000-000000000631', '2020-S10', 50),
  ('00000000-0000-0000-0000-000000000633', '2020-S10', 99);

select tests.ok(array_length(private.month_periods('2026-12-01'), 1) = 5 and (private.month_periods('2026-12-01'))[1] = '2026-S49', 'mois : semaines dont le jeudi est dans le mois');

select tests.login((select vis from u));
select tests.throws($$select public.presence_ranking()$$, 'réservé au personnel', '42501');
select tests.login((select ag from u));
select tests.ok((select (public.presence_ranking() -> 'week' -> 'rows' -> 0 ->> 'name') = 'Bruno SECOND'), 'semaine passée : premier du podium');
select tests.ok((select (public.presence_ranking() -> 'all' -> 'rows' -> 0 ->> 'name') = 'Alice PREMIERE'
  and (public.presence_ranking() -> 'all' -> 'rows' -> 0 ->> 'hours')::numeric = 70.5), 'général : total des heures');
select tests.ok(not (public.presence_ranking()::text like '%Chloe%'), 'agents partis exclus');
select tests.logout();
