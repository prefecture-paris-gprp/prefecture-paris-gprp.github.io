-- =============================================================================
-- 0125 — Radiations.
-- Les services publics demandent la radiation d'une personne (type : totale, FPE,
-- secours, forces de l'ordre ; ID Discord ; motifs ; captures, enregistrements, liens).
-- La Préfecture valide ou refuse, peut changer le type et étendre à « tout personnage »,
-- et demander des compléments. Chaque demande a une discussion ouverte à la
-- Préfecture et à tous les services. Registre consultable et cherchable par tous
-- les services. Responsables et membres d'un service y ont accès d'office ; un
-- responsable peut ouvrir l'accès aux radiations seules à d'autres personnes
-- (« voir » ou « demander »).
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('radiations.read', 'Radiations', 'Consulter les radiations', 'Registre des radiations, demandes et discussions', false),
  ('radiations.manage', 'Radiations', 'Traiter les radiations', 'Valider ou refuser, changer le type, « tout personnage », demander des compléments, gérer les accès', true)
on conflict (code) do nothing;
insert into public.user_permissions(user_id, permission_code)
select distinct user_id, c from public.user_permissions, unnest(array['radiations.read', 'radiations.manage']) c where permission_code = 'admin.permissions'
on conflict do nothing;

-- -----------------------------------------------------------------------------
-- Accès propres aux radiations (personnel ajouté par un service)
-- -----------------------------------------------------------------------------
create table public.radiation_access (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.budget_accounts(id),
  discord_id text not null check (discord_id ~ '^[0-9]{5,25}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  level text not null check (level in ('voir', 'demander')),
  granted_by_name text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_name text
);
create unique index radiation_access_active on public.radiation_access(account_id, discord_id) where revoked_at is null;
create trigger radiation_access_nodelete before delete on public.radiation_access for each row execute function private.forbid_delete();
alter table public.radiation_access enable row level security;

-- Comptes de services de l'utilisateur pour les radiations : niveau et rôle.
create or replace function private.radiation_accounts(p_user uuid)
returns table(account_id uuid, name text, level text, responsable boolean) language sql stable security definer set search_path = '' as $$
  with me as (select discord_id from public.profiles where id = p_user and status in ('pending', 'approved') and discord_id is not null),
  src as (
    select m.account_id, 'demander'::text as level, m.role = 'responsable' as resp from public.budget_account_members m, me
      where m.discord_id = me.discord_id and m.revoked_at is null
    union all
    select r.account_id, r.level, false from public.radiation_access r, me
      where r.discord_id = me.discord_id and r.revoked_at is null)
  select a.id, a.name, case when bool_or(s.level = 'demander') then 'demander' else 'voir' end, bool_or(s.resp)
  from src s join public.budget_accounts a on a.id = s.account_id and a.active
  group by a.id, a.name, a.sort_order order by a.sort_order, a.name
$$;

create or replace function private.radiation_can_read() returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_any_perm(array['radiations.read', 'radiations.manage']) or exists (select 1 from private.radiation_accounts(auth.uid()))
$$;
create or replace function private.radiation_can_request(p_account uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.radiation_accounts(auth.uid()) a where a.level = 'demander' and (p_account is null or a.account_id = p_account))
$$;

create policy radiation_access_read on public.radiation_access for select to authenticated
  using (private.has_perm('radiations.manage') or exists (select 1 from private.radiation_accounts(auth.uid()) a where a.account_id = radiation_access.account_id and a.responsable));

-- -----------------------------------------------------------------------------
-- Demandes, discussion, pièces
-- -----------------------------------------------------------------------------
create table public.radiation_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  account_id uuid not null references public.budget_accounts(id),
  target_name text not null check (length(trim(target_name)) between 2 and 120),
  target_discord_id text not null check (target_discord_id ~ '^[0-9]{5,25}$'),
  requested_type text not null check (requested_type in ('totale', 'fpe', 'secours', 'force_ordre')),
  type text not null check (type in ('totale', 'fpe', 'secours', 'force_ordre')),
  all_characters boolean not null default false,
  reasons text not null check (length(trim(reasons)) between 3 and 8000),
  links text[] not null default '{}',
  status text not null default 'en_attente' check (status in ('en_attente', 'complement', 'validee', 'refusee', 'annulee')),
  decision_note text,
  decided_at timestamptz,
  decided_by_name text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  created_by_name text,
  updated_at timestamptz not null default now()
);
create index radiation_requests_status_idx on public.radiation_requests(status, created_at desc);
create index radiation_requests_discord_idx on public.radiation_requests(target_discord_id);
create trigger radiation_requests_nodelete before delete on public.radiation_requests for each row execute function private.forbid_delete();
alter table public.radiation_requests enable row level security;
create policy radiation_requests_read on public.radiation_requests for select to authenticated using (private.radiation_can_read());

create table public.radiation_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.radiation_requests(id),
  kind text not null default 'message' check (kind in ('message', 'systeme')),
  author_id uuid references public.profiles(id),
  author_name text,
  author_account_id uuid references public.budget_accounts(id),
  author_prefecture boolean not null default false,
  body text not null check (length(trim(body)) between 1 and 8000),
  created_at timestamptz not null default now()
);
create index radiation_messages_req_idx on public.radiation_messages(request_id, created_at);
create trigger radiation_messages_nodelete before delete on public.radiation_messages for each row execute function private.forbid_delete();
alter table public.radiation_messages enable row level security;
create policy radiation_messages_read on public.radiation_messages for select to authenticated using (private.radiation_can_read());

create table public.radiation_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.radiation_requests(id),
  message_id uuid references public.radiation_messages(id),
  path text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{1,5}$'),
  name text not null check (length(name) between 1 and 200),
  mime text not null check (length(mime) <= 100),
  size bigint not null check (size between 1 and 52428800),
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index radiation_files_req_idx on public.radiation_files(request_id);
create trigger radiation_files_nodelete before delete on public.radiation_files for each row execute function private.forbid_delete();
alter table public.radiation_files enable row level security;
create policy radiation_files_read on public.radiation_files for select to authenticated using (private.radiation_can_read());

grant select on public.radiation_requests, public.radiation_messages, public.radiation_files, public.radiation_access to authenticated;

-- Pièces jointes : captures, enregistrements, PDF (50 Mo max), stockage privé.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('radiations', 'radiations', false, 52428800, array['image/*', 'video/*', 'audio/*', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['image/*', 'video/*', 'audio/*', 'application/pdf'];
drop policy if exists radiations_files_read on storage.objects;
create policy radiations_files_read on storage.objects for select to authenticated
  using (bucket_id = 'radiations' and private.radiation_can_read());
drop policy if exists radiations_files_insert on storage.objects;
create policy radiations_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'radiations' and (private.has_perm('radiations.manage') or private.radiation_can_request(null))
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.[a-z0-9]{1,5}$');

-- -----------------------------------------------------------------------------
-- Fonctions
-- -----------------------------------------------------------------------------
create or replace function private.radiation_type_label(p text) returns text language sql immutable as $$
  select case p when 'totale' then 'Radiation totale' when 'fpe' then 'FPE' when 'secours' then 'Secours' when 'force_ordre' then 'Forces de l''ordre' else p end
$$;

create or replace function public.radiation_me() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  return jsonb_build_object(
    'prefecture', case when private.has_perm('radiations.manage') then 'manage' when private.has_perm('radiations.read') then 'read' end,
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('account_id', a.account_id, 'name', a.name, 'level', a.level, 'responsable', a.responsable))
      from private.radiation_accounts(auth.uid()) a), '[]'::jsonb));
end $$;

create or replace function private.radiation_sys(p_request uuid, p_body text) returns void language sql security definer set search_path = '' as $$
  insert into public.radiation_messages(request_id, kind, author_id, author_name, author_prefecture, body)
  values (p_request, 'systeme', auth.uid(), private.actor_name(), private.has_perm('radiations.manage'), p_body)
$$;

create or replace function private.radiation_links(p jsonb) returns text[] language plpgsql immutable set search_path = '' as $$
declare r text[] := '{}'; v text;
begin
  if p is null or jsonb_typeof(p) <> 'array' then return r; end if;
  for v in select trim(x) from jsonb_array_elements_text(p) x loop
    continue when v = '';
    if v !~* '^https?://[^[:space:]]+$' or length(v) > 500 then raise exception 'Lien invalide : %', left(v, 60) using errcode = '22023'; end if;
    r := r || v;
  end loop;
  if cardinality(r) > 20 then raise exception 'Trop de liens (20 au plus)' using errcode = '22023'; end if;
  return r;
end $$;

create or replace function public.radiation_create(p_account uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_type text := p ->> 'type'; v_name text := left(trim(coalesce(p ->> 'target_name', '')), 120);
  v_discord text := trim(coalesce(p ->> 'target_discord_id', '')); v_reasons text := trim(coalesce(p ->> 'reasons', '')); v_ref text; v_service text;
begin
  if not private.radiation_can_request(p_account) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if length(v_name) < 2 then raise exception 'Nom de la personne obligatoire' using errcode = '22023'; end if;
  if v_discord !~ '^[0-9]{5,25}$' then raise exception 'ID Discord invalide (chiffres uniquement)' using errcode = '22023'; end if;
  if v_type is null or v_type not in ('totale', 'fpe', 'secours', 'force_ordre') then raise exception 'Type de radiation invalide' using errcode = '22023'; end if;
  if length(v_reasons) < 3 then raise exception 'Motifs obligatoires' using errcode = '22023'; end if;
  if length(v_reasons) > 8000 then raise exception 'Motifs trop longs' using errcode = '22023'; end if;
  v_ref := private.new_ref('RAD');
  insert into public.radiation_requests(ref, account_id, target_name, target_discord_id, requested_type, type, reasons, links, created_by, created_by_name)
  values (v_ref, p_account, v_name, v_discord, v_type, v_type, v_reasons, private.radiation_links(p -> 'links'), auth.uid(), private.actor_name())
  returning id into v_id;
  select name into v_service from public.budget_accounts where id = p_account;
  perform private.audit('radiation_create', 'radiation_requests', v_id::text, null,
    jsonb_build_object('ref', v_ref, 'service', v_service, 'type', v_type, 'discord', v_discord), 'radiations');
  perform private.notify_perm('radiations.manage', 'radiations', 'Demande de radiation ' || v_ref || ' — ' || v_service,
    private.radiation_type_label(v_type) || ' : ' || v_name || ' (' || v_discord || ')', '/radiations/' || v_id, 'normal', 'radiation_requests', v_id::text, 'rad-new-' || v_id);
  return v_id;
end $$;

-- Pièce jointe déposée dans le stockage (chemin « <demande>/<uuid>.<ext> »).
create or replace function public.radiation_file_add(p_request uuid, p_message uuid, p_path text, p_name text, p_mime text, p_size bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests; v_id uuid;
begin
  select * into r from public.radiation_requests where id = p_request;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if not (private.has_perm('radiations.manage') or private.radiation_can_request(null)) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if r.status = 'annulee' then raise exception 'Demande annulée' using errcode = '22023'; end if;
  if split_part(coalesce(p_path, ''), '/', 1) <> p_request::text then raise exception 'Fichier invalide' using errcode = '22023'; end if;
  if p_message is not null and not exists (select 1 from public.radiation_messages where id = p_message and request_id = p_request) then
    raise exception 'Message introuvable' using errcode = 'P0002';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'radiations' and name = p_path) then raise exception 'Fichier non reçu' using errcode = 'P0002'; end if;
  insert into public.radiation_files(request_id, message_id, path, name, mime, size, uploaded_by_name)
  values (p_request, p_message, p_path, left(coalesce(nullif(trim(p_name), ''), 'fichier'), 200), left(coalesce(p_mime, 'application/octet-stream'), 100), p_size, private.actor_name())
  returning id into v_id;
  return v_id;
end $$;

-- Message dans la discussion : Préfecture (traitement) ou tout service pouvant demander.
create or replace function public.radiation_message_add(p_request uuid, p_body text, p_account uuid default null) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests; v_id uuid; v_pref boolean := private.has_perm('radiations.manage'); v_acc uuid; v_body text := trim(coalesce(p_body, ''));
begin
  select * into r from public.radiation_requests where id = p_request for update;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if v_body = '' then raise exception 'Message vide' using errcode = '22023'; end if;
  if length(v_body) > 8000 then raise exception 'Message trop long' using errcode = '22023'; end if;
  if not v_pref then
    select a.account_id into v_acc from private.radiation_accounts(auth.uid()) a
      where a.level = 'demander' and (p_account is null or a.account_id = p_account)
      order by (a.account_id = r.account_id) desc limit 1;
    if v_acc is null then raise exception 'Permission refusée' using errcode = '42501'; end if;
  end if;
  insert into public.radiation_messages(request_id, author_id, author_name, author_account_id, author_prefecture, body)
  values (p_request, auth.uid(), private.actor_name(), v_acc, v_pref, v_body) returning id into v_id;
  -- Réponse du service demandeur à une demande de complément : retour en attente.
  if not v_pref and r.status = 'complement' and v_acc = r.account_id then
    update public.radiation_requests set status = 'en_attente', updated_at = now() where id = p_request;
    perform private.radiation_sys(p_request, 'Complément apporté : demande de nouveau en attente.');
  else
    update public.radiation_requests set updated_at = now() where id = p_request;
  end if;
  if v_pref then
    if r.created_by is not null and r.created_by <> auth.uid() then
      perform private.notify(r.created_by, 'radiations', 'Radiation ' || r.ref || ' : message de la Préfecture', left(v_body, 300), '/radiations/' || r.id, 'normal');
    end if;
  else
    perform private.notify_perm('radiations.manage', 'radiations', 'Radiation ' || r.ref || ' : nouveau message', left(v_body, 300),
      '/radiations/' || r.id, 'normal', 'radiation_requests', r.id::text, 'rad-msg-' || v_id);
  end if;
  return v_id;
end $$;

-- Demande de complément par la Préfecture.
create or replace function public.radiation_request_info(p_request uuid, p_body text) returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests; v_id uuid;
begin
  perform private.require_perm('radiations.manage');
  select * into r from public.radiation_requests where id = p_request for update;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if r.status not in ('en_attente', 'complement') then raise exception 'Cette demande est déjà traitée' using errcode = '22023'; end if;
  v_id := public.radiation_message_add(p_request, p_body, null);
  update public.radiation_requests set status = 'complement', updated_at = now() where id = p_request;
  perform private.radiation_sys(p_request, 'Complément demandé par la Préfecture.');
  if r.created_by is not null then
    perform private.notify(r.created_by, 'radiations', 'Radiation ' || r.ref || ' : complément demandé', left(trim(p_body), 300), '/radiations/' || r.id, 'high');
  end if;
  return v_id;
end $$;

-- Décision : validation (type et « tout personnage » modifiables) ou refus.
create or replace function public.radiation_decide(p_request uuid, p_decision text, p_type text, p_all_characters boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_type text;
begin
  perform private.require_perm('radiations.manage');
  select * into r from public.radiation_requests where id = p_request for update;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if r.status not in ('en_attente', 'complement') then raise exception 'Cette demande est déjà traitée' using errcode = '22023'; end if;
  if p_decision not in ('validee', 'refusee') then raise exception 'Décision invalide' using errcode = '22023'; end if;
  v_type := coalesce(p_type, r.type);
  if v_type not in ('totale', 'fpe', 'secours', 'force_ordre') then raise exception 'Type de radiation invalide' using errcode = '22023'; end if;
  if p_decision = 'refusee' and v_note is null then raise exception 'Motif du refus obligatoire' using errcode = '22023'; end if;
  update public.radiation_requests set status = p_decision, type = v_type, all_characters = coalesce(p_all_characters, r.all_characters),
    decision_note = v_note, decided_at = now(), decided_by_name = private.actor_name(), updated_at = now() where id = p_request;
  perform private.radiation_sys(p_request, case p_decision when 'validee' then 'Radiation validée : ' || private.radiation_type_label(v_type)
    || case when coalesce(p_all_characters, r.all_characters) then ' — tout personnage' else '' end else 'Demande refusée' end || coalesce(' — ' || v_note, ''));
  perform private.audit('radiation_decide', 'radiation_requests', p_request::text, jsonb_build_object('type', r.type, 'statut', r.status),
    jsonb_build_object('decision', p_decision, 'type', v_type, 'tout_personnage', coalesce(p_all_characters, r.all_characters)), 'radiations', v_note);
  if r.created_by is not null then
    perform private.notify(r.created_by, 'radiations', 'Radiation ' || r.ref || ' ' || case p_decision when 'validee' then 'validée' else 'refusée' end,
      r.target_name || ' — ' || private.radiation_type_label(v_type) || coalesce(' : ' || v_note, ''), '/radiations/' || r.id, 'high');
  end if;
end $$;

-- Modification du type ou de « tout personnage » après décision.
create or replace function public.radiation_amend(p_request uuid, p_type text, p_all_characters boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform private.require_perm('radiations.manage');
  select * into r from public.radiation_requests where id = p_request for update;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if r.status = 'annulee' then raise exception 'Demande annulée' using errcode = '22023'; end if;
  if p_type not in ('totale', 'fpe', 'secours', 'force_ordre') then raise exception 'Type de radiation invalide' using errcode = '22023'; end if;
  if p_type = r.type and coalesce(p_all_characters, r.all_characters) = r.all_characters then return; end if;
  update public.radiation_requests set type = p_type, all_characters = coalesce(p_all_characters, r.all_characters), updated_at = now() where id = p_request;
  perform private.radiation_sys(p_request, 'Type modifié : ' || private.radiation_type_label(p_type)
    || case when coalesce(p_all_characters, r.all_characters) then ' — tout personnage' else '' end || coalesce(' — ' || v_note, ''));
  perform private.audit('radiation_amend', 'radiation_requests', p_request::text, jsonb_build_object('type', r.type, 'tout_personnage', r.all_characters),
    jsonb_build_object('type', p_type, 'tout_personnage', coalesce(p_all_characters, r.all_characters)), 'radiations', v_note);
end $$;

-- Annulation par le service demandeur tant que la demande n'est pas traitée.
create or replace function public.radiation_cancel(p_request uuid, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare r public.radiation_requests;
begin
  select * into r from public.radiation_requests where id = p_request for update;
  if r.id is null then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if not private.radiation_can_request(r.account_id) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if r.status not in ('en_attente', 'complement') then raise exception 'Cette demande est déjà traitée' using errcode = '22023'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.radiation_requests set status = 'annulee', decision_note = trim(p_reason), decided_at = now(), decided_by_name = private.actor_name(), updated_at = now()
  where id = p_request;
  perform private.radiation_sys(p_request, 'Demande annulée par le service : ' || trim(p_reason));
  perform private.audit('radiation_cancel', 'radiation_requests', p_request::text, null, null, 'radiations', trim(p_reason));
end $$;

-- Accès aux radiations seules : responsable du service ou Préfecture.
create or replace function public.radiation_access_grant(p_account uuid, p_discord text, p_name text, p_level text) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_d text := trim(coalesce(p_discord, '')); v_n text := trim(coalesce(p_name, ''));
begin
  if not (private.has_perm('radiations.manage')
    or exists (select 1 from private.radiation_accounts(auth.uid()) a where a.account_id = p_account and a.responsable)) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  if not exists (select 1 from public.budget_accounts where id = p_account and active) then raise exception 'Service introuvable' using errcode = 'P0002'; end if;
  if v_d !~ '^[0-9]{5,25}$' then raise exception 'ID Discord invalide (chiffres uniquement)' using errcode = '22023'; end if;
  if length(v_n) < 2 then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if p_level not in ('voir', 'demander') then raise exception 'Niveau d''accès invalide' using errcode = '22023'; end if;
  update public.radiation_access set revoked_at = now(), revoked_by_name = private.actor_name()
  where account_id = p_account and discord_id = v_d and revoked_at is null;
  insert into public.radiation_access(account_id, discord_id, name, level, granted_by_name) values (p_account, v_d, left(v_n, 120), p_level, private.actor_name())
  returning id into v_id;
  perform private.audit('radiation_access_grant', 'radiation_access', v_id::text, null, jsonb_build_object('discord', v_d, 'niveau', p_level), 'radiations');
  return v_id;
end $$;

create or replace function public.radiation_access_revoke(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare a public.radiation_access;
begin
  select * into a from public.radiation_access where id = p_id for update;
  if a.id is null or a.revoked_at is not null then raise exception 'Accès introuvable' using errcode = 'P0002'; end if;
  if not (private.has_perm('radiations.manage')
    or exists (select 1 from private.radiation_accounts(auth.uid()) x where x.account_id = a.account_id and x.responsable)) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  update public.radiation_access set revoked_at = now(), revoked_by_name = private.actor_name() where id = p_id;
  perform private.audit('radiation_access_revoke', 'radiation_access', p_id::text, null, jsonb_build_object('discord', a.discord_id), 'radiations');
end $$;

-- Les services visibles pour le choix (Préfecture : tous les services actifs).
create or replace function public.radiation_services() returns table(id uuid, name text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.radiation_can_read() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return query select b.id, b.name from public.budget_accounts b where b.active order by b.sort_order, b.name;
end $$;

-- -----------------------------------------------------------------------------
-- Approbation automatique : personnel ajouté uniquement pour les radiations.
-- -----------------------------------------------------------------------------
create or replace function private.service_autoapprove(p_discord text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select p.id, p.company_name,
           coalesce((select b.name from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
             where m.discord_id = p.discord_id and m.revoked_at is null and b.active order by m.created_at limit 1),
             (select b.name from public.radiation_access x join public.budget_accounts b on b.id = x.account_id
             where x.discord_id = p.discord_id and x.revoked_at is null and b.active order by x.created_at limit 1)) as service
    from public.profiles p
    where p.discord_id = p_discord and p.status = 'pending' and p.access_kind = 'service'
      and (exists (select 1 from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
                  where m.discord_id = p.discord_id and m.revoked_at is null and b.active)
        or exists (select 1 from public.radiation_access x join public.budget_accounts b on b.id = x.account_id
                  where x.discord_id = p.discord_id and x.revoked_at is null and b.active))
    for update of p
  loop
    update public.profiles set status = 'approved', approved_at = now(), approved_by = auth.uid(),
      company_name = coalesce(nullif(company_name, ''), r.service)
    where id = r.id;
    insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
    values (r.id, 'status_changed', 'pending', 'approved', 'Rattachement au service public « ' || r.service || ' »', auth.uid());
    perform private.audit('account_status', 'profiles', r.id::text, jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', 'approved', 'service', r.service), 'admin', 'Approbation automatique : rattachement au service public');
    perform private.notify(r.id, 'compte', 'Votre accès a été approuvé', 'Vous avez accès à l''espace « ' || r.service || ' ».', '/', 'high');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function private.radiation_access_autoapprove() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.revoked_at is null then perform private.service_autoapprove(new.discord_id); end if;
  return null;
end $$;
create trigger radiation_access_autoapprove after insert on public.radiation_access for each row execute function private.radiation_access_autoapprove();

revoke all on function private.radiation_accounts(uuid), private.radiation_can_read(), private.radiation_can_request(uuid), private.radiation_sys(uuid, text),
  private.radiation_links(jsonb), private.radiation_type_label(text), private.radiation_access_autoapprove() from public, anon, authenticated;
grant execute on function private.radiation_can_read(), private.radiation_can_request(uuid), private.radiation_accounts(uuid) to authenticated;
revoke all on function public.radiation_me(), public.radiation_create(uuid, jsonb), public.radiation_file_add(uuid, uuid, text, text, text, bigint),
  public.radiation_message_add(uuid, text, uuid), public.radiation_request_info(uuid, text), public.radiation_decide(uuid, text, text, boolean, text),
  public.radiation_amend(uuid, text, boolean, text), public.radiation_cancel(uuid, text), public.radiation_access_grant(uuid, text, text, text),
  public.radiation_access_revoke(uuid), public.radiation_services() from public, anon;
grant execute on function public.radiation_me(), public.radiation_create(uuid, jsonb), public.radiation_file_add(uuid, uuid, text, text, text, bigint),
  public.radiation_message_add(uuid, text, uuid), public.radiation_request_info(uuid, text), public.radiation_decide(uuid, text, text, boolean, text),
  public.radiation_amend(uuid, text, boolean, text), public.radiation_cancel(uuid, text), public.radiation_access_grant(uuid, text, text, text),
  public.radiation_access_revoke(uuid), public.radiation_services() to authenticated;

alter publication supabase_realtime add table public.radiation_messages;
