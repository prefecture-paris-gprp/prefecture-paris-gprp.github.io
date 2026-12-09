-- Webhook exclusif d'un service public : toutes les notifications Discord qui le concernent
-- (y compris ses demandes de moyens, réponses, prévisions et demandes de crise, qui partent
-- d'ordinaire dans le salon des Finances) sont envoyées uniquement dans le salon du service.

alter table public.budget_accounts add column if not exists webhook_exclusive boolean not null default false;

drop function if exists public.budget_account_set_webhook(uuid, text);
create or replace function public.budget_account_set_webhook(p_id uuid, p_url text, p_exclusive boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.budget_accounts;
begin
  perform private.require_perm('budget.manage');
  select * into a from public.budget_accounts where id = p_id for update;
  if a.id is null then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  if p_url is not null and p_url <> '' and p_url !~ '^https://(ptb\.|canary\.)?(discord|discordapp)\.com/api/webhooks/[0-9]{5,25}/[A-Za-z0-9_-]{20,200}$' then
    raise exception 'URL de webhook Discord invalide' using errcode = '22023';
  end if;
  -- p_url null : on garde le webhook actuel (seule l'option « exclusif » change) ; '' : on le retire.
  update public.budget_accounts set
    webhook_url = case when p_url is null then webhook_url else nullif(p_url, '') end,
    webhook_exclusive = case when (case when p_url is null then webhook_url else nullif(p_url, '') end) is null then false
                             else coalesce(p_exclusive, webhook_exclusive) end
  where id = p_id returning * into a;
  perform private.audit('budget_account_webhook', 'budget_accounts', p_id::text, null,
    jsonb_build_object('webhook', a.webhook_url is not null, 'exclusif', a.webhook_exclusive), 'budget');
end $$;
revoke all on function public.budget_account_set_webhook(uuid, text, boolean) from public, anon;
grant execute on function public.budget_account_set_webhook(uuid, text, boolean) to authenticated;

create or replace function private.budget_event(p_code text, p_key text, p_account uuid, p_link text, p_vars jsonb, p_attachment jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.notification_events; a public.budget_accounts; v_acc uuid := p_account;
  v_fin boolean := p_code in ('budget_demande', 'budget_reponse', 'budget_prevision');
  v_role text := private.budget_finance_role();
  v_service_role text;
  v_mentions jsonb;
  v_route uuid;
begin
  select * into e from public.notification_events where code = p_code;
  if e.code is null or not e.enabled then return; end if;
  -- Bulletin de demande : le service est celui du document.
  if v_acc is null and p_code = 'budget_demande' and p_key ~ '^doc-[0-9a-f-]{36}$' then
    select d.account_id into v_acc from public.budget_documents d where d.id = substr(p_key, 5)::uuid;
  end if;
  if v_acc is not null then select * into a from public.budget_accounts where id = v_acc; end if;
  -- Une réponse vient du service lui-même : on ne le mentionne pas.
  v_service_role := case when p_code in ('budget_reponse', 'budget_etat_paye') then null else a.discord_role_id end;
  -- État de paye : ce sont les agents payés qui sont mentionnés (liste figée au versement).
  if p_code = 'budget_etat_paye' and p_key ~ '^doc-[0-9a-f-]{36}$' then
    select d.data -> 'mentions' into v_mentions from public.budget_documents d where d.id = substr(p_key, 5)::uuid;
  end if;
  -- Salon d'envoi : celui du service, sauf les échanges avec les Finances (leur salon), sauf webhook exclusif.
  v_route := case when not v_fin or (a.webhook_exclusive and a.webhook_url is not null) then a.id end;
  -- Demande de crise d'un service à webhook exclusif : son salon uniquement.
  if v_acc is null and p_code = 'crise_demande' then
    select b.id into v_route from public.budget_accounts b
    where b.name = p_vars ->> 'service' and b.webhook_exclusive and b.webhook_url is not null limit 1;
  end if;
  insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload, mention_role_id, budget_account_id)
  values (p_code, p_key, case when a.id is not null then 'role' else 'channel' end, e.label, p_link,
    coalesce(p_vars, '{}'::jsonb) || jsonb_build_object('service', coalesce(a.name, p_vars ->> 'service', 'Préfecture'))
      || case when jsonb_typeof(v_mentions) = 'array' then jsonb_build_object('mentions', v_mentions) else '{}'::jsonb end
      || case when p_attachment is not null then jsonb_build_object('attachment', p_attachment) else '{}'::jsonb end
      || case when v_fin and v_role is not null and v_role is distinct from v_service_role then jsonb_build_object('extra_roles', jsonb_build_array(v_role)) else '{}'::jsonb end,
    v_service_role, v_route)
  on conflict (idempotency_key) do nothing;
end $$;

CREATE OR REPLACE FUNCTION public.budget_account_summary(p_account uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare a public.budget_accounts;
begin
  if not private.can_read_budget(p_account) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  select * into a from public.budget_accounts where id = p_account;
  if a.id is null then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'id', a.id, 'code', a.code, 'name', a.name, 'kind', a.kind, 'active', a.active, 'discordRoleId', a.discord_role_id,
    'hasWebhook', a.webhook_url is not null, 'webhookExclusive', a.webhook_exclusive,
    'total', private.budget_balance(a.id),
    'unallocated', private.budget_balance(a.id),
    'envelopes', private.envelopes_json(a.id, false),
    'pendingRequests', (select count(*) from public.budget_requests r where r.account_id = a.id and r.status in ('recue', 'precisions', 'a_valider')),
    'members', case when private.has_any_perm(array['budget.manage']) or private.is_budget_member(a.id, 'responsable') then
      coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'discordId', m.discord_id, 'role', m.role, 'since', m.created_at) order by m.role, m.name)
        from public.budget_account_members m where m.account_id = a.id and m.revoked_at is null), '[]'::jsonb) end);
end $$;

