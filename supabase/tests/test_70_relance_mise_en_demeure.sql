-- Déclaration en retard : relance 4 jours après la date limite, mise en demeure à la date limite suivante.
delete from public.tax_rule_versions;
insert into public.tax_rule_versions(version, params, reason, source) values (1,
  '{"baremeIS":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCot":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCotBase":"individuel",
    "majoration":10,"majorationOffice":40,"delaiMiseEnDemeureJours":3,"delaiJours":2,"exoActive":false,"exoIS":85,"exoCot":35,"exoPeriodes":3,
    "exoDegressif":true,"debutSuivi":"2026-S42","rappelEcheance":{"actif":true}}', 'test', 'import');
create temp table u as select tests.create_user('Admin', '100000000000000001') as admin, tests.create_user('Patron', '500000000000000001') as pa;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage', 'finance.declarations']);
create temp table c(id uuid, ok uuid); grant all on c to authenticated, service_role;
select tests.login((select admin from u));
insert into c(id) select public.company_create('Garage', null, '500000000000000001', 'Patron', 'aucune', '2026-S47', 't');
update c set ok = public.company_create('Dispensée', null, '500000000000000002', 'Autre', 'aucune', '2026-S47', 't');
select tests.logout();
-- La seconde entreprise est dispensée de S47 : ni relance ni mise en demeure pour cette semaine.
insert into public.company_period_waivers(company_id, period, reason) select ok, '2026-S47', 'test' from c;
delete from public.discord_outbox;

set role service_role;
-- S47 : date limite mardi 24/11 23h59 (Paris), retard le mercredi.
select tests.ok((public.fiscal_tick('2026-11-24 23:05:00+00') ->> 'missing')::int = 1, 'date limite passée : avis de retard');
select tests.ok((public.fiscal_tick('2026-11-28 22:30:00+00') ->> 'relances')::int = 0, 'moins de 4 jours de retard : pas de relance');
select tests.ok((public.fiscal_tick('2026-11-28 23:05:00+00') ->> 'relances')::int = 1, '4 jours de retard : relance');
select public.fiscal_tick('2026-11-29 10:00:00+00');
reset role;
select tests.ok((select count(*) from public.company_notices where kind = 'relance') = 1, 'relance envoyée une seule fois');
select tests.ok((select ref like 'RR-2026S47-%' and data ->> 'period' = '2026-S47' and message like 'Relance%2026-S47%'
  from public.company_notices where kind = 'relance'), 'relance : référence, période et message');
select tests.ok((select count(*) from public.company_notices where company_id = (select ok from c)) = 0, 'semaine dispensée : aucune relance');

set role service_role;
-- S48 : date limite mardi 01/12 23h59. S47 toujours absente → mise en demeure.
select tests.ok((public.fiscal_tick('2026-12-01 22:30:00+00') ->> 'misesEnDemeure')::int = 0, 'avant la date limite suivante : pas de mise en demeure');
select tests.ok((public.fiscal_tick('2026-12-01 23:05:00+00') ->> 'misesEnDemeure')::int = 1, 'date limite suivante passée : mise en demeure');
select public.fiscal_tick('2026-12-02 08:00:00+00');
reset role;
select tests.ok((select count(*) from public.company_notices where kind = 'mise_en_demeure') = 1, 'une seule mise en demeure');
select tests.ok((select ref like 'MD-2026S47-%' and data ->> 'period' = '2026-S47' and (data ->> 'officePct')::numeric = 40
  and (data ->> 'regularisationJours')::int = 3 and data -> 'missing' = '["2026-S47", "2026-S48"]'::jsonb and message like '%3 jours pour régulariser%40 %%'
  from public.company_notices where kind = 'mise_en_demeure'), 'mise en demeure : semaines manquantes, délai et taxation d''office');
select tests.ok((select company_id from public.company_notices where kind = 'mise_en_demeure') = (select id from c), 'seule l''entreprise en défaut est mise en demeure');
select tests.ok((select count(*) from public.notifications n join public.profiles p on p.id = n.user_id
  where p.discord_id = '100000000000000001' and n.title like 'Mise en demeure envoyée%') = 1, 'les Finances publiques sont prévenues');

set role service_role;
select public.company_notice_result(id, 'x/' || kind || '/r.png', null) from public.company_notices where kind in ('relance', 'mise_en_demeure');
reset role;
select tests.ok((select count(*) from public.discord_outbox where event_type = 'relance_retard' and payload -> 'attachment' ->> 'path' = 'x/relance/r.png') = 1,
  'Discord : relance avec l''image');
select tests.ok((select count(*) from public.discord_outbox where event_type = 'mise_en_demeure' and payload -> 'attachment' ->> 'path' = 'x/mise_en_demeure/r.png') = 1,
  'Discord : mise en demeure avec l''image');

-- Désactivées dans les règles fiscales : plus rien.
update public.tax_rule_versions set params = params || '{"relanceRetard":{"actif":false},"miseEnDemeure":{"actif":false}}';
set role service_role;
select tests.ok((public.fiscal_tick('2026-12-05 23:05:00+00') ->> 'relances')::int = 0
  and (public.fiscal_tick('2026-12-08 23:05:00+00') ->> 'misesEnDemeure')::int = 0, 'relance et mise en demeure désactivables');
reset role;
