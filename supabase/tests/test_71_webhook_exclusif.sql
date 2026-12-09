-- Webhook exclusif d'un service : toutes ses notifications partent dans son salon.
create temp table u as select tests.create_user('Admin', '100000000000000001') as admin, tests.create_user('Membre', '600000000000000001') as mbr;
grant select on u to authenticated;
select tests.approve((select admin from u), array['budget.manage']);
create temp table k(gign uuid, pn uuid); grant all on k to authenticated;
select tests.login((select admin from u));
insert into k(gign) select public.budget_account_save(null, 'GIGN test', null, true, 1);
update k set pn = public.budget_account_save(null, 'PN test', null, true, 2);
select public.budget_account_set_webhook((select gign from k), 'https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz', true);
select public.budget_account_set_webhook((select pn from k), 'https://discord.com/api/webhooks/123456780/abcdefghijklmnopqrstuvwxyz');
select tests.ok((public.budget_account_summary((select gign from k)) ->> 'webhookExclusive')::boolean, 'option exclusive enregistrée');
select tests.ok(not (public.budget_account_summary((select pn from k)) ->> 'webhookExclusive')::boolean, 'par défaut : non exclusif');
select tests.logout();
select tests.login((select mbr from u));
select tests.throws($$select public.budget_account_set_webhook((select gign from k), '', false)$$, 'réservé aux finances', '42501');
select tests.logout();

delete from public.discord_outbox;
select private.budget_event('budget_demande', 'k-g', (select gign from k), '/x', '{}'::jsonb, null);
select private.budget_event('budget_demande', 'k-p', (select pn from k), '/x', '{}'::jsonb, null);
select private.budget_event('budget_decision', 'k-p2', (select pn from k), '/x', '{}'::jsonb, null);
select private.budget_event('crise_demande', 'k-cg', null, '/x', '{"service":"GIGN test"}'::jsonb, null);
select private.budget_event('crise_demande', 'k-cp', null, '/x', '{"service":"PN test"}'::jsonb, null);
select tests.ok((select budget_account_id from public.discord_outbox where idempotency_key = 'k-g') = (select gign from k), 'exclusif : demande de moyens dans le salon du service');
select tests.ok((select budget_account_id from public.discord_outbox where idempotency_key = 'k-p') is null, 'non exclusif : demande de moyens chez les Finances');
select tests.ok((select budget_account_id from public.discord_outbox where idempotency_key = 'k-p2') = (select pn from k), 'décision : salon du service (inchangé)');
select tests.ok((select budget_account_id from public.discord_outbox where idempotency_key = 'k-cg') = (select gign from k), 'exclusif : demande de crise dans le salon du service');
select tests.ok((select budget_account_id from public.discord_outbox where idempotency_key = 'k-cp') is null, 'non exclusif : demande de crise chez la Préfecture');

select tests.login((select admin from u));
select public.budget_account_set_webhook((select gign from k), null, false);
select tests.logout();
select tests.ok((select webhook_url is not null and not webhook_exclusive from public.budget_accounts where id = (select gign from k)), 'option retirée, webhook conservé');
select tests.login((select admin from u));
select public.budget_account_set_webhook((select gign from k), null, true);
select public.budget_account_set_webhook((select gign from k), '', true);
select tests.logout();
select tests.ok((select webhook_url is null and not webhook_exclusive from public.budget_accounts where id = (select gign from k)), 'sans webhook : jamais exclusif');
