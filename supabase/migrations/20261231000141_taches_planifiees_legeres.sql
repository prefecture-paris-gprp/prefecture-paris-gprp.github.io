-- Tâches planifiées plus légères : les fonctions appelées chaque minute ne sont lancées
-- que s'il y a du travail en attente, et l'historique de pg_cron est purgé chaque jour.

-- Y a-t-il du travail pour la tâche p_job ? (mêmes conditions que les fonctions *_pending / *_claim)
create or replace function private.cron_due(p_job text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_job
    when 'discord-dispatch' then exists (select 1 from public.discord_outbox o
      where (o.status in ('pending', 'failed') and o.next_attempt_at <= now()) or (o.status = 'sending' and o.locked_at < now() - interval '5 minutes'))
    when 'push-dispatch' then exists (select 1 from public.push_outbox o
      where (o.status in ('pending', 'failed') and o.next_attempt_at <= now()) or (o.status = 'sending' and o.locked_at < now() - interval '5 minutes'))
    when 'budget-docs' then
      exists (select 1 from public.budget_documents where status = 'pending' or (status = 'failed' and attempts < 5))
      or exists (select 1 from public.tax_assessments where image_status = 'pending' or (image_status = 'failed' and image_attempts < 5))
      or exists (select 1 from public.company_notices where status = 'pending' or (status = 'failed' and attempts < 3))
      or exists (select 1 from public.radiation_notices where status = 'pending' or (status = 'failed' and attempts < 3))
    when 'assessment-pdf' then exists (select 1 from public.tax_assessments where pdf_status in ('pending', 'failed'))
    when 'hr-pdf' then
      exists (select 1 from public.payslips where pdf_status in ('pending', 'failed'))
      or exists (select 1 from public.contract_versions v join public.contracts c on c.id = v.contract_id
                 where v.pdf_status in ('pending', 'failed') and v.sent_at is not null and c.status <> 'annule')
    when 'declaration-ai' then exists (select 1 from public.declaration_ai_reviews v
      where v.status = 'pending'
         or (v.status = 'running' and v.started_at < now() - interval '10 minutes' and v.attempts < 3)
         or (v.status = 'error' and v.attempts < 3 and v.started_at < now() - interval '10 minutes'))
    else true end;
$$;
revoke all on function private.cron_due(text) from public, anon, authenticated;

do $$
declare j record;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  -- Appel de la fonction seulement s'il y a du travail (« select net.http_post(...) where ... »).
  for j in execute $q$select jobid, jobname, command from cron.job
    where jobname in ('discord-dispatch', 'push-dispatch', 'budget-docs', 'assessment-pdf', 'hr-pdf', 'declaration-ai')
      and command not like '%private.cron_due%' and command ~* '^\s*select\s+net\.http_post\('$q$ loop
    perform cron.alter_job(j.jobid, command := regexp_replace(j.command, '[\s;]+$', '') || format(' where private.cron_due(%L)', j.jobname));
  end loop;
  -- Le rafraîchissement des prévisions budgétaires (fait jusqu'ici à chaque appel de budget-docs) passe toutes les 5 minutes.
  if not exists (select 1 from cron.job where jobname = 'budget-tick') then
    perform cron.schedule('budget-tick', '*/5 * * * *', 'select public.budget_tick()');
  end if;
  -- Historique de pg_cron : 2 jours suffisent.
  if not exists (select 1 from cron.job where jobname = 'cron-history-cleanup') then
    perform cron.schedule('cron-history-cleanup', '23 4 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
  end if;
end $$;
