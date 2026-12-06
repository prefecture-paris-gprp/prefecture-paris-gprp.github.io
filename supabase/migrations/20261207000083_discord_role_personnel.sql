-- =============================================================================
-- 0083 — Notifications Discord personnelles (bulletin de paie, contrats…) réglées
-- sur « mention d'un rôle » : un seul message groupé au lieu d'un message (et
-- d'une mention du rôle) par personne. Ex. 15 bulletins validés d'un coup = 1
-- message. Même principe que les événements d'entreprise (migration 0044).
-- =============================================================================
create or replace function private.emit_event(p_code text, p_key text, p_vars jsonb, p_mention text, p_company uuid default null, p_link text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.notification_events; g public.discord_outbox; v_vars jsonb := coalesce(p_vars, '{}'::jsonb);
begin
  select * into e from public.notification_events where code = p_code;
  if e.code is null or not e.enabled then return; end if;
  if e.mention_mode is distinct from 'role' or p_company is not null or p_mention is null then
    insert into public.discord_outbox(event_type, idempotency_key, company_id, target, message, link, payload, mention_discord_id)
    values (p_code, p_key, p_company, case when p_company is not null then 'company_leader' when p_mention is not null then 'person' else 'role' end,
      coalesce(v_vars ->> 'message', e.label), p_link, v_vars, p_mention)
    on conflict (idempotency_key) do nothing;
    return;
  end if;
  -- Mention du rôle : regroupe les envois identiques des 10 dernières minutes.
  if exists (select 1 from public.discord_outbox where idempotency_key = p_key or payload -> 'keys' ? p_key) then return; end if;
  select * into g from public.discord_outbox o
  where o.event_type = p_code and o.target = 'role' and o.status = 'pending' and o.payload ? 'keys'
    and (o.payload - 'keys' - 'nombre') = v_vars and o.created_at > now() - interval '10 minutes'
  order by o.created_at desc limit 1 for update skip locked;
  if g.id is null then
    insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload)
    values (p_code, 'grp-' || p_key, 'role', coalesce(v_vars ->> 'message', e.label), p_link,
      v_vars || jsonb_build_object('keys', jsonb_build_array(p_key), 'nombre', 1));
  else
    update public.discord_outbox set payload = payload || jsonb_build_object('keys', (payload -> 'keys') || to_jsonb(p_key),
      'nombre', jsonb_array_length(payload -> 'keys') + 1) where id = g.id;
  end if;
end $$;
