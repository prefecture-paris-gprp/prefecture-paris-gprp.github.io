-- §15/§17 Ouverture automatique de la période, rappel, déclaration manquante
delete from public.tax_rule_versions; -- règles propres au test
insert into public.tax_rule_versions(version, params, reason, source) values (1,
  '{"baremeIS":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCot":[{"taux":0,"jusqua":null,"libelle":""}],"baremeCotBase":"individuel",
    "majoration":10,"delaiJours":2,"exoActive":false,"exoIS":85,"exoCot":35,"exoPeriodes":3,"exoDegressif":true,"debutSuivi":"2026-S42",
    "rappelEcheance":{"actif":true,"heure":18},"relanceRetard":{"actif":false},"miseEnDemeure":{"actif":false}}', 'test', 'import');
create temp table u as select tests.create_user('Admin', '100000000000000001') as admin, tests.create_user('Patron', '500000000000000001') as pa;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage', 'companies.sanctions']);
create temp table c(id uuid, closed uuid); grant all on c to authenticated, service_role;
select tests.login((select admin from u));
insert into c(id) select public.company_create('Garage', null, '500000000000000001', 'Patron', 'aucune', '2026-S40', 't');
update c set closed = public.company_create('Fermée', null, '500000000000000002', 'Autre', 'aucune', '2026-S40', 't');
select public.sanction_create((select closed from c), 'fermeture', 'Fermeture', null, null, null, null, null);
select tests.logout();
delete from public.discord_outbox;

set role service_role;
-- Lundi 23/11/2026 08:00 Paris : la période S47 s'ouvre
select tests.ok((public.fiscal_tick('2026-11-23 07:00:00+00') ->> 'opened')::int = 1, 'lundi : période S47 ouverte automatiquement');
select tests.ok((public.fiscal_tick('2026-11-23 07:15:00+00') ->> 'opened')::int = 1, 'seconde exécution sans effet de bord…');
reset role;
select tests.ok((select count(*) from public.discord_outbox where event_type = 'periode_ouverte') = 1, '… un seul message Discord (idempotence)');
select tests.ok((select message from public.discord_outbox where event_type = 'periode_ouverte') like '%2026-S47%24/11/2026 à 23h59%',
  'le message indique la période et l''échéance (mardi 23h59, heure de Paris)');
select tests.ok((select count(*) from public.discord_outbox where company_id = (select closed from c)) = 0,
  'une entreprise sous fermeture administrative ne reçoit pas de relance déclarative');
set role service_role;
-- Mardi 24/11 22:15 Paris (échéance 23h59) : rappel 2 h avant
select tests.ok((public.fiscal_tick('2026-11-24 20:30:00+00') ->> 'reminded')::int = 0, 'pas de rappel plus de 2 h avant l''échéance');
select tests.ok((public.fiscal_tick('2026-11-24 21:15:00+00') ->> 'reminded')::int = 1, '2 h avant l''échéance : rappel');
-- Mercredi 25/11 00:05 Paris : manquante
select tests.ok((public.fiscal_tick('2026-11-24 23:05:00+00') ->> 'missing')::int = 1, 'mercredi : déclaration manquante signalée');
reset role;
select tests.ok((select count(*) from public.notifications n join public.profiles p on p.id = n.user_id where p.discord_id = '500000000000000001') = 3,
  'le dirigeant actuel reçoit aussi les 3 notifications dans l''application');
select tests.ok((select count(*) from public.discord_outbox where company_id = (select id from c)) = 1
  and (select count(*) from public.company_notices where company_id = (select id from c) and kind in ('rappel', 'retard') and status = 'pending') = 2,
  'ouverture en file, rappel et avis de retard en image à produire');
select tests.ok((select data ->> 'period' = '2026-S47' and (data ->> 'majorationPct')::numeric >= 0 and ref like 'RD-2026S47-%' from public.company_notices where company_id = (select id from c) and kind = 'rappel'),
  'rappel : période, majoration et référence');
select tests.ok((select data ->> 'kind' = 'retard' and ref like 'DR-2026S47-%' and message like '%majoration automatique%' from public.company_notices where company_id = (select id from c) and kind = 'retard'),
  'retard : majoration automatique annoncée');
set role service_role;
select tests.ok((select count(*) from public.company_notices_pending(5)) = 2, 'rappel et retard remis à l''Edge Function');
select public.company_notice_result(id, 'x/' || kind || '/r.png', null) from public.company_notices where company_id = (select id from c);
reset role;
select tests.ok((select count(*) from public.discord_outbox where company_id = (select id from c) and event_type = 'rappel_echeance'
  and payload -> 'attachment' ->> 'path' = 'x/rappel/r.png') = 1, 'Discord : rappel avec l''image jointe');
select tests.ok((select count(*) from public.discord_outbox where company_id = (select id from c) and event_type = 'declaration_manquante'
  and payload -> 'attachment' ->> 'path' = 'x/retard/r.png' and message like '%majoration automatique%') = 1, 'Discord : déclaration en retard avec l''image « majoration »');
select tests.login((select admin from u));
select tests.throws($$select public.fiscal_tick()$$, 'la tâche planifiée n''est pas appelable par un utilisateur', '42501');
select tests.logout();
