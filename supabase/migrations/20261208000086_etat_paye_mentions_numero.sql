-- =============================================================================
-- 0086 — État de paye (Discord « Salaires versés ») :
--  1. le message mentionne les agents payés (leur Discord), et plus aucun rôle ;
--  2. numéro unique : PY-<semaine>-<HHMI> se répétait quand deux versements
--     avaient lieu dans la même minute ; il devient séquentiel par semaine
--     (PY-2026S49-01, -02…).
-- =============================================================================

create or replace function public.pay_mark_paid(p_ids uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare n int; v_ids uuid[]; v_pref uuid := (select id from public.budget_accounts where kind = 'prefecture'); v_env uuid; per record; v_lines jsonb; v_before bigint;
  v_label text; v_ref text;
begin
  perform private.require_perm('paie.pay');
  with u as (
    update public.payslips set status = 'paye', paid_by = auth.uid(), paid_by_name = private.actor_name(), paid_at = now()
    where id = any(p_ids) and status = 'valide' returning id
  ) select coalesce(array_agg(id), '{}') into v_ids from u;
  n := coalesce(array_length(v_ids, 1), 0);
  perform private.audit('payslip_paid', 'payslips', array_to_string(p_ids, ','), null, jsonb_build_object('count', n), 'paie');
  if n = 0 or v_pref is null then return n; end if;
  v_env := (select id from public.budget_envelopes where account_id = v_pref and kind = 'salaires' and active order by sort_order limit 1);
  for per in select ps.period, sum(ps.amount)::bigint as total, count(*) as nb from public.payslips ps where ps.id = any(v_ids) group by ps.period loop
    v_label := 'Salaires versés — ' || per.period;
    v_before := case when v_env is not null then private.envelope_balance(v_env) else private.budget_balance(v_pref) end;
    perform private.budget_write(v_pref, null, -per.total, 'salaires', v_label, 'PY-' || replace(per.period, '-', ''), null, null, null, true);
    if v_env is not null then perform private.envelope_write(v_env, -per.total, 'salaires', v_label, null, true); end if;
    select jsonb_agg(jsonb_build_object('nom', coalesce(ps.snapshot -> 'agent' ->> 'nom', a.first_name || ' ' || upper(a.last_name)),
        'detail', concat_ws(' · ', ps.snapshot -> 'agent' ->> 'grade', nullif(lower(coalesce(ps.snapshot ->> 'primeNom', '')), ''),
          case when (ps.snapshot ->> 'plafonne')::boolean then 'plafond de ' || private.euro((ps.snapshot ->> 'payeMax')::bigint) end),
        'heures', (ps.snapshot ->> 'heuresPayees')::numeric, 'taux', (ps.snapshot ->> 'taux')::bigint, 'prime', coalesce((ps.snapshot ->> 'prime')::bigint, 0),
        'verse', ps.amount) order by ps.amount desc)
      into v_lines
    from public.payslips ps join public.agents a on a.id = ps.agent_id where ps.id = any(v_ids) and ps.period = per.period;
    -- Numéro séquentiel par semaine (l'ancien, fondé sur l'heure, se répétait
    -- quand deux versements tombaient dans la même minute).
    perform pg_advisory_xact_lock(hashtext('etat_paye:' || per.period));
    v_ref := 'PY-' || replace(per.period, '-', '') || '-' || lpad((1 + (select count(*) from public.budget_documents d
      where d.kind = 'etat_paye' and d.data ->> 'period' = per.period))::text, 2, '0');
    while exists (select 1 from public.budget_documents d where d.kind = 'etat_paye' and d.ref = v_ref) loop
      v_ref := v_ref || 'b';
    end loop;
    perform private.budget_document('etat_paye', v_pref, null, jsonb_build_object('ref', v_ref,
      'period', per.period, 'service', 'Préfecture', 'lines', v_lines, 'agentsCount', per.nb, 'total', per.total,
      'primes', (select coalesce(sum((ps.snapshot ->> 'prime')::bigint), 0) from public.payslips ps where ps.id = any(v_ids) and ps.period = per.period),
      'envelopeBefore', v_before, 'envelopeAfter', v_before - per.total, 'paidAt', now(), 'paidBy', private.actor_name(),
      'mentions', (select coalesce(jsonb_agg(distinct a.discord_id), '[]'::jsonb) from public.payslips ps join public.agents a on a.id = ps.agent_id
        where ps.id = any(v_ids) and ps.period = per.period and a.discord_id ~ '^[0-9]{5,25}$')));
  end loop;
  return n;
end $$;

-- Événement de document : mentions des agents payés en payload.
create or replace function private.budget_event(p_code text, p_key text, p_account uuid, p_link text, p_vars jsonb, p_attachment jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  e public.notification_events; a public.budget_accounts; v_acc uuid := p_account;
  v_fin boolean := p_code in ('budget_demande', 'budget_reponse', 'budget_prevision');
  v_role text := private.budget_finance_role();
  v_service_role text;
  v_mentions jsonb;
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
  insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload, mention_role_id, budget_account_id)
  values (p_code, p_key, case when a.id is not null then 'role' else 'channel' end, e.label, p_link,
    coalesce(p_vars, '{}'::jsonb) || jsonb_build_object('service', coalesce(a.name, p_vars ->> 'service', 'Préfecture'))
      || case when jsonb_typeof(v_mentions) = 'array' then jsonb_build_object('mentions', v_mentions) else '{}'::jsonb end
      || case when p_attachment is not null then jsonb_build_object('attachment', p_attachment) else '{}'::jsonb end
      || case when v_fin and v_role is not null and v_role is distinct from v_service_role then jsonb_build_object('extra_roles', jsonb_build_array(v_role)) else '{}'::jsonb end,
    v_service_role, case when v_fin then null else a.id end)
  on conflict (idempotency_key) do nothing;
end $$;

-- Le message mentionne les agents payés : mode « personne concernée ».
update public.notification_events set mention_mode = 'destinataire',
  description = 'Quand les salaires de la Préfecture sont versés, avec l''état de paye en image. Mentionne les agents payés.'
where code = 'budget_etat_paye';
