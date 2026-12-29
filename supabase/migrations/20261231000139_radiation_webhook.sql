-- =============================================================================
-- 0139 — Radiation validée : fiche en image envoyée sur un webhook Discord.
-- Événement « radiation_validee » (catégorie Sécurité, salon réglable dans
-- Administration → Notifications Discord). Message « Radiation TYPE NOM Prénom »
-- avec la fiche jointe, dessinée par l'Edge Function budget-docs. Sans image
-- après 3 échecs, le message part seul.
-- =============================================================================
insert into public.notification_events(code, category, label, description, variables, default_template, enabled, mention_mode, sort_order, attach_document)
values ('radiation_validee', 'Sécurité', 'Radiation validée',
  'Quand une radiation est validée (ou saisie directement par la Préfecture), avec la fiche de radiation en image.',
  array['type', 'personne', 'discord', 'ref', 'service', 'lien'], 'Radiation {type} {personne}', true, 'aucune', 95, true)
on conflict (code) do nothing;

create or replace function private.radiation_type_short(p text) returns text language sql immutable as $$
  select case p when 'totale' then 'TOTALE' when 'fpe' then 'FPE' when 'secours' then 'SECOURS' when 'force_ordre' then 'FORCES DE L''ORDRE' else upper(p) end
$$;

create table public.radiation_notices (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.radiation_requests(id),
  outbox_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'generated', 'failed')),
  attempts int not null default 0,
  path text,
  error text,
  data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.radiation_notices enable row level security;  -- aucune lecture directe

-- Validation (décision ou saisie directe) → fiche à dessiner.
create or replace function private.radiation_validated() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_service text;
begin
  if new.status <> 'validee' or (tg_op = 'UPDATE' and old.status = 'validee') then return new; end if;
  select name into v_service from public.budget_accounts where id = new.account_id;
  insert into public.radiation_notices(request_id, outbox_key, data)
  values (new.id, 'radiation-validee-' || new.id, jsonb_build_object(
    'ref', new.ref, 'service', v_service, 'name', new.target_name, 'discordId', new.target_discord_id,
    'type', new.type, 'typeLabel', private.radiation_type_label(new.type), 'allCharacters', new.all_characters,
    'reasons', new.reasons, 'note', new.decision_note, 'requestedAt', new.created_at, 'requestedBy', new.created_by_name,
    'decidedAt', coalesce(new.decided_at, now()), 'decidedBy', coalesce(new.decided_by_name, new.created_by_name)))
  on conflict (outbox_key) do nothing;
  return new;
end $$;
drop trigger if exists radiation_requests_validated on public.radiation_requests;
create trigger radiation_requests_validated after insert or update of status on public.radiation_requests
  for each row execute function private.radiation_validated();

create or replace function private.radiation_notice_discord(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.radiation_notices; e public.notification_events; v_msg text;
begin
  select * into n from public.radiation_notices where id = p_id;
  if n.id is null then return; end if;
  select * into e from public.notification_events where code = 'radiation_validee';
  if e.code is null or not e.enabled then return; end if;
  v_msg := 'Radiation ' || private.radiation_type_short(n.data ->> 'type') || ' ' || (n.data ->> 'name');
  insert into public.discord_outbox(event_type, idempotency_key, target, message, link, payload)
  values ('radiation_validee', n.outbox_key, 'channel', v_msg, '/radiations/' || n.request_id,
    jsonb_build_object('message', v_msg, 'type', private.radiation_type_short(n.data ->> 'type'), 'personne', n.data ->> 'name',
      'discord', n.data ->> 'discordId', 'ref', n.data ->> 'ref', 'service', n.data ->> 'service')
      || case when p_path is not null and coalesce(e.attach_document, true)
           then jsonb_build_object('attachment', jsonb_build_object('bucket', 'radiations', 'path', p_path, 'name', (n.data ->> 'ref') || '.png')) else '{}'::jsonb end)
  on conflict (idempotency_key) do nothing;
end $$;

-- Pour l'Edge Function : fiches à dessiner, puis résultat.
create or replace function public.radiation_notices_pending(p_limit int default 5)
returns setof public.radiation_notices language plpgsql security definer set search_path = '' as $$
begin
  return query update public.radiation_notices n set attempts = n.attempts + 1
  where n.id in (select id from public.radiation_notices where status = 'pending' or (status = 'failed' and attempts < 3)
                 order by created_at limit p_limit for update skip locked)
  returning n.*;
end $$;

create or replace function public.radiation_notice_result(p_id uuid, p_path text, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.radiation_notices;
begin
  select * into n from public.radiation_notices where id = p_id;
  if n.id is null then return; end if;
  if p_error is not null then
    update public.radiation_notices set status = 'failed', error = left(p_error, 500) where id = p_id;
    if n.attempts >= 3 then perform private.radiation_notice_discord(n.id, null); end if;  -- sans image après 3 échecs
    return;
  end if;
  update public.radiation_notices set status = 'generated', path = p_path, error = null where id = p_id;
  perform private.radiation_notice_discord(n.id, p_path);
end $$;
revoke all on function public.radiation_notices_pending(int), public.radiation_notice_result(uuid, text, text) from public, anon, authenticated;
grant execute on function public.radiation_notices_pending(int), public.radiation_notice_result(uuid, text, text) to service_role;
grant select, update on public.radiation_notices to service_role;

-- Message de test : fiche d'exemple.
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
    when 'radiation_validee' then 'radiation' end;
end $$;
