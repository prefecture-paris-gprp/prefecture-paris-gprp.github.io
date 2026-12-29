-- Tâches planifiées : la fonction n'est lancée que s'il y a du travail en attente
select tests.ok(private.cron_due('inconnue'), 'tâche inconnue : toujours lancée');
select tests.ok(private.cron_due('radiation') is not null, 'réponse pour toute tâche');
select tests.ok(not private.cron_due('declaration-ai') or exists (select 1 from public.declaration_ai_reviews where status in ('pending', 'running', 'error')), 'analyse IA : rien en attente sans demande');
select tests.ok(not private.cron_due('discord-dispatch') or exists (select 1 from public.discord_outbox where status in ('pending', 'failed', 'sending')), 'Discord : rien en attente sans message');
