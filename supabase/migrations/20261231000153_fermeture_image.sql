-- =============================================================================
-- 0153 — Fermeture administrative en image sur Discord.
-- Le message de fermeture (création manuelle ou clôture d'un contrôle) passe par
-- company_notices : l'Edge Function budget-docs dessine l'arrêté de fermeture
-- (public.fermeture_notices_pending), puis le message part avec l'image jointe.
-- En mention de rôle ou si « Joindre le document » est décoché : message texte seul.
-- =============================================================================

alter table public.company_notices drop constraint if exists company_notices_kind_check;
alter table public.company_notices add constraint company_notices_kind_check
  check (kind in ('rappel', 'retard', 'relance', 'mise_en_demeure', 'controle', 'fermeture'));

create or replace function private.enqueue_discord(p_event text, p_key text, p_company uuid, p_message text, p_link text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.notification_events; v_name text := (select name from public.companies where id = p_company); g public.discord_outbox; v_list jsonb; v_text text;
  s public.company_sanctions;
begin
  select * into e from public.notification_events where code = p_event;
  if e.code is not null and not e.enabled then return; end if;
  -- Fermeture adressée à l'entreprise : avec l'arrêté en image.
  if p_event = 'fermeture' and p_company is not null and e.mention_mode is distinct from 'role' and coalesce(e.attach_document, true) and p_key like 'sanction-%' then
    select * into s from public.company_sanctions where id = nullif(substr(p_key, 10), '')::uuid;
    if s.id is not null then
      if exists (select 1 from public.company_notices where outbox_key = p_key) or exists (select 1 from public.discord_outbox where idempotency_key = p_key) then return; end if;
      insert into public.company_notices(kind, ref, company_id, outbox_key, message, data)
      values ('fermeture', s.ref, p_company, p_key, p_message, jsonb_build_object(
        'kind', 'fermeture', 'ref', s.ref, 'company', v_name, 'issuedAt', now(), 'reason', s.reason, 'authority', s.authority,
        'decidedOn', s.decided_on, 'startsAt', s.starts_at, 'endsAt', s.ends_at, 'amount', s.amount));
      return;
    end if;
  end if;
  if e.mention_mode is distinct from 'role' or p_company is null then
    insert into public.discord_outbox(event_type, idempotency_key, company_id, message, link, payload)
    values (p_event, p_key, p_company, p_message, p_link, jsonb_build_object('message', p_message, 'entreprise', v_name))
    on conflict (idempotency_key) do nothing;
    return;
  end if;
  -- Déjà annoncé (seul ou dans un groupe) : rien à faire.
  if exists (select 1 from public.discord_outbox where idempotency_key = p_key or payload -> 'keys' ? p_key) then return; end if;
  select * into g from public.discord_outbox o
  where o.event_type = p_event and o.target = 'role' and o.status = 'pending' and o.payload ? 'entreprises'
    and o.message = p_message and o.created_at > now() - interval '10 minutes'
  order by o.created_at desc limit 1 for update skip locked;
  if g.id is null then
    insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload)
    values (p_event, 'grp-' || p_key, 'role', p_message, null,
      jsonb_build_object('message', p_message, 'entreprise', v_name, 'entreprises', jsonb_build_array(v_name), 'keys', jsonb_build_array(p_key), 'nombre', 1));
    return;
  end if;
  v_list := (g.payload -> 'entreprises') || to_jsonb(v_name);
  select case when jsonb_array_length(v_list) <= 25 then string_agg(x, ', ')
    else string_agg(x, ', ') filter (where n <= 25) || ' et ' || (jsonb_array_length(v_list) - 25) || ' autres' end
    into v_text from jsonb_array_elements_text(v_list) with ordinality t(x, n);
  update public.discord_outbox set payload = payload || jsonb_build_object('entreprises', v_list, 'entreprise', v_text,
    'keys', (payload -> 'keys') || to_jsonb(p_key), 'nombre', jsonb_array_length(v_list))
  where id = g.id;
end $$;

create or replace function private.notice_discord(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.company_notices; e public.notification_events; v_code text;
begin
  select * into n from public.company_notices where id = p_id;
  if n.id is null then return; end if;
  v_code := case n.kind when 'retard' then 'declaration_manquante' when 'rappel' then 'rappel_echeance'
    when 'relance' then 'relance_retard' when 'mise_en_demeure' then 'mise_en_demeure' when 'fermeture' then 'fermeture'
    else case n.data ->> 'stage' when 'ouverture' then 'controle_ouvert' when 'convocation' then 'controle_convocation' else 'controle_clos' end end;
  select * into e from public.notification_events where code = v_code;
  if e.code is not null and not e.enabled then return; end if;
  -- Déclaration déposée entre-temps : plus besoin du message.
  if n.kind not in ('controle', 'fermeture') and exists (select 1 from public.tax_declarations d where d.company_id = n.company_id and d.period = n.data ->> 'period' and d.status in ('submitted', 'validated')) then return; end if;
  insert into public.discord_outbox(event_type, idempotency_key, company_id, message, link, payload)
  values (v_code, n.outbox_key, n.company_id, n.message, '/entreprise/' || n.company_id
      || case n.kind when 'controle' then '?onglet=controles' when 'fermeture' then '?onglet=sanctions' else '?onglet=declarations' end,
    jsonb_build_object('message', n.message, 'entreprise', n.data ->> 'company', 'ref', n.ref)
      || case when p_path is not null and coalesce(e.attach_document, true)
           then jsonb_build_object('attachment', jsonb_build_object('bucket', 'company-files', 'path', p_path, 'name', n.ref || '-' || coalesce(n.data ->> 'stage', n.kind) || '.png')) else '{}'::jsonb end)
  on conflict (idempotency_key) do nothing;
end $$;

-- Chaque dessin a sa file : une ancienne version de l'Edge Function ne dessine jamais une fermeture comme un rappel.
create or replace function public.company_notices_pending(p_limit int default 5)
returns setof public.company_notices language plpgsql security definer set search_path = '' as $$
begin
  return query update public.company_notices n set attempts = n.attempts + 1
  where n.id in (select id from public.company_notices where kind not in ('controle', 'fermeture') and (status = 'pending' or (status = 'failed' and attempts < 3))
                 order by created_at limit p_limit for update skip locked)
  returning n.*;
end $$;

create or replace function public.fermeture_notices_pending(p_limit int default 5)
returns setof public.company_notices language plpgsql security definer set search_path = '' as $$
begin
  return query update public.company_notices n set attempts = n.attempts + 1
  where n.id in (select id from public.company_notices where kind = 'fermeture' and (status = 'pending' or (status = 'failed' and attempts < 3))
                 order by created_at limit p_limit for update skip locked)
  returning n.*;
end $$;
revoke all on function public.company_notices_pending(int), public.fermeture_notices_pending(int) from public, anon, authenticated;
grant execute on function public.company_notices_pending(int), public.fermeture_notices_pending(int) to service_role;

-- Filet : une fermeture dont l'image n'a pas été produite en 10 minutes part sans image.
create or replace function private.fermeture_notices_fallback()
returns void language plpgsql security definer set search_path = '' as $$
declare n record;
begin
  for n in select id from public.company_notices where kind = 'fermeture' and status in ('pending', 'failed') and created_at < now() - interval '10 minutes' loop
    update public.company_notices set status = 'failed', error = coalesce(error, 'Image non produite') where id = n.id;
    perform private.notice_discord(n.id, null);
  end loop;
end $$;

-- Exemple d'image (Administration → Notifications Discord → Tester).
create or replace function public.notification_test_image_kind(p_code text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('discord.manage');
  if not exists (select 1 from public.notification_events where code = p_code) then
    raise exception 'Événement inconnu' using errcode = 'P0002';
  end if;
  return case p_code when 'bulletin_emis' then 'avis' when 'rappel_echeance' then 'rappel' when 'declaration_manquante' then 'retard'
    when 'relance_retard' then 'relance' when 'mise_en_demeure' then 'mise_en_demeure'
    when 'controle_ouvert' then 'controle:ouverture' when 'controle_convocation' then 'controle:convocation' when 'controle_clos' then 'controle:cloture'
    when 'radiation_validee' then 'radiation' when 'fermeture' then 'fermeture' end;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'fermeture-fallback') then
      perform cron.schedule('fermeture-fallback', '*/5 * * * *', 'select private.fermeture_notices_fallback()');
    end if;
  end if;
end $$;
