-- Exonérations accordées depuis la fiche entreprise (démarrage / manuelle).
create temp table u as select
  tests.create_user('Admin', '100000000000000001') as admin,
  tests.create_user('Fisc', '100000000000000002') as fisc,
  tests.create_user('Agent', '100000000000000003') as agent;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage']);
select tests.approve((select fisc from u), array['finance.read', 'finance.declarations']);
select tests.approve((select agent from u), array['companies.manage']);

create temp table c(id uuid, w1 uuid, w2 uuid);
grant all on c to authenticated;
select tests.login((select admin from u));
insert into c(id) select public.company_create('Vignes Test', 'Viticulture', '500000000000000001', 'Patron A', 'aucune', null, 'test');
select tests.logout();

-- Droits
select tests.login((select agent from u));
select tests.throws($$select public.company_grant_exemption((select id from c), 'demarrage', '2030-S10', null, null, null, null, 'reprise')$$,
  'sans finance.declarations : impossible d''accorder une exonération', '42501');
select tests.logout();

select tests.login((select fisc from u));
select tests.throws($$select public.company_grant_exemption((select id from c), 'demarrage', '2030-S10', null, null, null, null, ' ')$$,
  'motif obligatoire', '22023');
select tests.throws($$select public.company_grant_exemption((select id from c), 'autre', '2030-S10', 3, 10, 10, false, 'x')$$,
  'type inconnu refusé', '22023');
select tests.throws($$select public.company_grant_exemption((select id from c), 'manuelle', '2030-S10', 0, 10, 10, false, 'x')$$,
  'durée hors limites refusée', '22023');
select tests.throws($$select public.company_grant_exemption((select id from c), 'manuelle', '2030-S10', 2, 120, 10, false, 'x')$$,
  'taux hors limites refusé', '22023');
select tests.throws($$select public.company_grant_exemption((select id from c), 'manuelle', '2030-S10', 2, 0, 0, false, 'x')$$,
  'exonération nulle refusée', '22023');

-- Démarrage : reprend le barème
update c set w1 = public.company_grant_exemption((select id from c), 'demarrage', '2030-S10', 99, 1, 1, false, 'Reprise de l''entreprise');
select tests.ok((select source = 'accordee' and periods = ((private.current_tax_rules()).params ->> 'exoPeriodes')::int
  and rate_is = ((private.current_tax_rules()).params ->> 'exoIS')::numeric
  and rate_cot = ((private.current_tax_rules()).params ->> 'exoCot')::numeric
  and degressive = ((private.current_tax_rules()).params ->> 'exoDegressif')::boolean
  from public.company_exemption_windows where id = (select w1 from c)), 'démarrage : durée et taux du barème en vigueur (valeurs saisies ignorées)');
select tests.throws($$select public.company_grant_exemption((select id from c), 'manuelle', '2030-S10', 2, 10, 10, false, 'x')$$,
  'deux exonérations ne peuvent pas commencer la même semaine', '23505');

-- Manuelle : taux et durée choisis
update c set w2 = public.company_grant_exemption((select id from c), 'manuelle', '2030-S20', 2, 50, 20, false, 'Décision du préfet');
select tests.logout();

select tests.ok((select source = 'manuelle' and periods = 2 and rate_is = 50 and rate_cot = 20 and not degressive
  from public.company_exemption_windows where id = (select w2 from c)), 'manuelle : durée et taux saisis');
select tests.ok((select (private.exemption_for((select id from c), '2030-S10', (private.current_tax_rules()).params, false) ->> 'rang')::int = 1),
  'exonération de démarrage appliquée dès sa première semaine');
select tests.ok((select private.exemption_for((select id from c), '2030-S09', (private.current_tax_rules()).params, false) is null),
  'rien avant le début');
select tests.ok((select e ->> 'rang' = '2' and (e ->> 'exoIS')::numeric = 50 and (e ->> 'exoCot')::numeric = 20
  from private.exemption_for((select id from c), '2030-S21', (private.current_tax_rules()).params, false) e), 'manuelle appliquée avec ses taux');
select tests.ok((select private.exemption_for((select id from c), '2030-S22', (private.current_tax_rules()).params, false) is null),
  'fin de l''exonération manuelle');
select tests.ok((select (private.exemption_for((select id from c), '2030-S21', (private.current_tax_rules()).params || '{"exoActive": false}', false) ->> 'rang') = '2'),
  'une exonération accordée s''applique même si l''exonération automatique est désactivée');
select tests.ok((select count(*) from public.audit_log where action = 'exemption_grant') = 2, 'octrois journalisés');

-- Retrait
select tests.login((select agent from u));
select tests.throws($$select public.company_revoke_exemption((select w2 from c), 'erreur')$$, 'retrait réservé à finance.declarations', '42501');
select tests.logout();
select tests.login((select fisc from u));
select tests.throws($$select public.company_revoke_exemption((select w2 from c), '')$$, 'retrait : motif obligatoire', '22023');
select public.company_revoke_exemption((select w2 from c), 'Saisie en double');
select tests.ok((select count(*) from public.company_exemption_windows where id = (select w2 from c)) = 0, 'exonération retirée');
select tests.logout();
select tests.ok((select count(*) from public.audit_log where action = 'exemption_revoke') = 1, 'retrait journalisé');
