-- =============================================================================
-- 0136 — Pas de nouvelle mention de rôle pour la même chose.
-- Quand un événement en mode « rôle » a déjà été annoncé au rôle (mêmes
-- variables, même lien, dans les 7 derniers jours) et qu'un nouvel envoi ne
-- concerne qu'une personne (ex. un bulletin de paie ajouté ou refait pour un
-- agent après l'annonce de la période), seule la personne concernée est
-- mentionnée ; le rôle n'est pas mentionné une deuxième fois.
-- =============================================================================
create or replace function private.emit_event(p_code text, p_key text, p_vars jsonb, p_mention text, p_company uuid default null, p_link text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.notification_events; g public.discord_outbox; v_vars jsonb := coalesce(p_vars, '{}'::jsonb); v_role boolean;
begin
  select * into e from public.notification_events where code = p_code;
  if e.code is null or not e.enabled then return; end if;
  if p_company is not null or p_mention is null or e.mention_mode = 'aucune' then
    insert into public.discord_outbox(event_type, idempotency_key, company_id, target, message, link, payload, mention_discord_id)
    values (p_code, p_key, p_company, case when p_company is not null then 'company_leader' when p_mention is not null then 'person' else 'role' end,
      coalesce(v_vars ->> 'message', e.label), p_link, v_vars, p_mention)
    on conflict (idempotency_key) do nothing;
    return;
  end if;
  v_role := e.mention_mode = 'role';
  -- Déjà annoncé (seul ou dans un groupe) : rien à faire.
  if exists (select 1 from public.discord_outbox where idempotency_key = p_key or payload -> 'keys' ? p_key) then return; end if;

  if v_role
    -- Pas d'annonce au rôle encore en attente à compléter…
    and not exists (select 1 from public.discord_outbox o where o.event_type = p_code and o.target = 'role' and o.status = 'pending' and o.payload ? 'keys'
      and (o.payload - 'keys' - 'nombre' - 'mentions') = v_vars and o.link is not distinct from p_link and o.created_at > now() - interval '10 minutes')
    -- …mais la même chose a déjà été annoncée au rôle : seule la personne concernée est mentionnée.
    and exists (select 1 from public.discord_outbox o where o.event_type = p_code and o.target = 'role' and o.status <> 'failed'
      and (o.payload - 'keys' - 'nombre' - 'mentions') = v_vars and o.link is not distinct from p_link and o.created_at > now() - interval '7 days') then
    v_role := false;
    v_vars := v_vars || jsonb_build_object('personne_seule', true);
  end if;

  -- Regroupe les envois identiques (mêmes variables, même lien) des 10 dernières minutes encore en attente.
  select * into g from public.discord_outbox o
  where o.event_type = p_code and o.target = case when v_role then 'role' else 'person' end and o.status = 'pending' and o.payload ? 'keys'
    and (o.payload - 'keys' - 'nombre' - 'mentions') = v_vars and o.link is not distinct from p_link
    and o.created_at > now() - interval '10 minutes'
    and (v_role or jsonb_array_length(o.payload -> 'mentions') < 60)
  order by o.created_at desc limit 1 for update skip locked;
  if g.id is null then
    insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload, mention_discord_id)
    values (p_code, 'grp-' || p_key, case when v_role then 'role' else 'person' end, coalesce(v_vars ->> 'message', e.label), p_link,
      v_vars || jsonb_build_object('keys', jsonb_build_array(p_key), 'nombre', 1)
        || case when v_role then '{}'::jsonb else jsonb_build_object('mentions', jsonb_build_array(p_mention)) end,
      case when v_role then null else p_mention end);
  else
    update public.discord_outbox set payload = payload || jsonb_build_object('keys', (payload -> 'keys') || to_jsonb(p_key),
      'nombre', jsonb_array_length(payload -> 'keys') + 1)
      || case when v_role or (payload -> 'mentions') ? p_mention then '{}'::jsonb
         else jsonb_build_object('mentions', (payload -> 'mentions') || to_jsonb(p_mention)) end
    where id = g.id;
  end if;
end $$;
