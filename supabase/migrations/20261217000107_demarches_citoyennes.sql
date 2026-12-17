-- Démarches de l'espace citoyen : demande de création d'entreprise, demande
-- d'organisation d'événement, suggestion d'événement.
--
--  * dépôt par un compte Discord (citoyen ou autre) ; création d'entreprise et
--    organisation d'événement exigent un compte finalisé (carte d'identité vérifiée) ;
--  * contenu du formulaire contrôlé et normalisé côté serveur ;
--  * instruction par les agents « contact.manage » (et « companies.manage » pour les
--    créations d'entreprise) : prise en charge, complément, décision motivée, échanges
--    avec pièces jointes ; l'entreprise peut être créée directement depuis la demande.

create table public.citizen_demarches (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  kind text not null check (kind in ('entreprise', 'evenement', 'suggestion')),
  requester_id uuid not null references public.profiles(id) on delete cascade,
  requester_label text not null,
  title text not null check (length(trim(title)) between 2 and 120),
  data jsonb not null,
  status text not null default 'deposee'
    check (status in ('deposee', 'instruction', 'complement', 'acceptee', 'refusee', 'annulee')),
  decision_note text,
  decided_at timestamptz,
  decided_by_name text,
  company_id uuid references public.companies(id),
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  requester_read_at timestamptz,
  staff_read_at timestamptz
);
create index citizen_demarches_requester on public.citizen_demarches (requester_id, created_at desc);
create index citizen_demarches_open on public.citizen_demarches (status, last_message_at desc);

create table public.citizen_demarche_messages (
  id uuid primary key default gen_random_uuid(),
  demarche_id uuid not null references public.citizen_demarches(id) on delete cascade,
  from_staff boolean not null,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text,
  body text not null check (length(trim(body)) between 1 and 4000),
  attachments jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index citizen_demarche_messages_d on public.citizen_demarche_messages (demarche_id, created_at);
create index citizen_demarche_messages_att on public.citizen_demarche_messages using gin (attachments jsonb_path_ops) where attachments <> '[]';

create or replace function private.demarche_staff(p_kind text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_perm('contact.manage') or (p_kind = 'entreprise' and private.has_perm('companies.manage'))
$$;

alter table public.citizen_demarches enable row level security;
alter table public.citizen_demarche_messages enable row level security;
create policy citizen_demarches_read on public.citizen_demarches for select to authenticated
  using (requester_id = auth.uid() or private.demarche_staff(kind));
create policy citizen_demarche_messages_read on public.citizen_demarche_messages for select to authenticated
  using (exists (select 1 from public.citizen_demarches d where d.id = demarche_id
                 and (d.requester_id = auth.uid() or private.demarche_staff(d.kind))));
revoke insert, update, delete, truncate on public.citizen_demarches, public.citizen_demarche_messages from anon, authenticated;

-- Les pièces jointes des démarches s'ouvrent comme celles des autres messages.
create or replace function private.attachment_visible(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select split_part(p_name, '/', 1) = auth.uid()::text
    or exists (select 1 from public.contact_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.budget_request_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.crise_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.chat_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.citizen_demarche_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
$$;

-- ---------------------------------------------------------------------------
-- Contrôle des formulaires
-- ---------------------------------------------------------------------------
create or replace function private.dm_text(p jsonb, k text, p_label text, p_min int, p_max int) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(trim(coalesce(p ->> k, '')), '');
begin
  if v is null then
    if p_min > 0 then raise exception '% : champ obligatoire', p_label using errcode = '22023'; end if;
    return null;
  end if;
  if length(v) < p_min then raise exception '% : % caractères au moins', p_label, p_min using errcode = '22023'; end if;
  if length(v) > p_max then raise exception '% : % caractères au plus', p_label, p_max using errcode = '22023'; end if;
  return v;
end $$;

create or replace function private.dm_choice(p jsonb, k text, p_label text, p_allowed text[]) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(trim(coalesce(p ->> k, '')), '');
begin
  if v is null or not (v = any(p_allowed)) then raise exception '% : choix invalide', p_label using errcode = '22023'; end if;
  return v;
end $$;

create or replace function private.dm_int(p jsonb, k text, p_label text, p_min bigint, p_max bigint, p_required boolean) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(trim(coalesce(p ->> k, '')), ''); n bigint;
begin
  if v is null then
    if p_required then raise exception '% : champ obligatoire', p_label using errcode = '22023'; end if;
    return null;
  end if;
  if v !~ '^[0-9]{1,13}$' then raise exception '% : nombre entier attendu', p_label using errcode = '22023'; end if;
  n := v::bigint;
  if n < p_min or n > p_max then raise exception '% : entre % et %', p_label, p_min, p_max using errcode = '22023'; end if;
  return n;
end $$;

create or replace function private.dm_ts(p jsonb, k text, p_label text, p_required boolean) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare v text := nullif(trim(coalesce(p ->> k, '')), ''); t timestamptz;
begin
  if v is null then
    if p_required then raise exception '% : champ obligatoire', p_label using errcode = '22023'; end if;
    return null;
  end if;
  begin t := v::timestamptz; exception when others then raise exception '% : date invalide', p_label using errcode = '22023'; end;
  return t;
end $$;

create or replace function private.demarche_normalize(p_kind text, p jsonb, out title text, out data jsonb)
language plpgsql stable set search_path = '' as $$
declare v_start timestamptz; v_end timestamptz; v_needs jsonb; v_org text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Formulaire invalide' using errcode = '22023'; end if;
  if p_kind = 'entreprise' then
    title := private.dm_text(p, 'nom', 'Nom de l''entreprise', 2, 80);
    data := jsonb_build_object(
      'nom', title,
      'secteur', private.dm_choice(p, 'secteur', 'Secteur', array['commerce', 'restauration', 'automobile', 'transport', 'agriculture', 'industrie',
        'services', 'loisirs', 'immobilier', 'securite', 'sante', 'autre']),
      'activite', private.dm_text(p, 'activite', 'Activité', 3, 200),
      'forme', private.dm_choice(p, 'forme', 'Forme juridique', array['EI', 'SARL', 'SAS', 'SA', 'autre']),
      'adresse', private.dm_text(p, 'adresse', 'Adresse ou locaux', 3, 200),
      'employes', private.dm_int(p, 'employes', 'Employés prévus', 0, 500, true),
      'apport', private.dm_int(p, 'apport', 'Apport de départ', 0, 1000000000000, false),
      'associes', private.dm_text(p, 'associes', 'Associés', 0, 500),
      'projet', private.dm_text(p, 'projet', 'Présentation du projet', 30, 4000),
      'contact', private.dm_text(p, 'contact', 'Moyen de contact en jeu', 0, 120));
    if exists (select 1 from public.companies where lower(trim(name)) = lower(title)) then
      raise exception 'Une entreprise porte déjà le nom « % »', title using errcode = '23505';
    end if;
  elsif p_kind = 'evenement' then
    title := private.dm_text(p, 'titre', 'Nom de l''événement', 3, 120);
    v_start := private.dm_ts(p, 'debut', 'Début', true);
    v_end := private.dm_ts(p, 'fin', 'Fin', true);
    if v_start < now() + interval '1 hour' then raise exception 'Début : l''événement doit avoir lieu dans le futur' using errcode = '22023'; end if;
    if v_end <= v_start then raise exception 'Fin : après le début' using errcode = '22023'; end if;
    if v_end > v_start + interval '14 days' then raise exception 'Durée : 14 jours au plus' using errcode = '22023'; end if;
    v_org := private.dm_choice(p, 'organisateur', 'Organisateur', array['particulier', 'entreprise', 'association']);
    select coalesce(jsonb_agg(x), '[]') into v_needs from (
      select distinct x from jsonb_array_elements_text(case when jsonb_typeof(p -> 'besoins') = 'array' then p -> 'besoins' else '[]' end) x
       where x in ('police', 'secours', 'fermeture_voies', 'stationnement', 'son', 'buvette')) s;
    data := jsonb_build_object(
      'titre', title,
      'type', private.dm_choice(p, 'type', 'Type d''événement', array['concert', 'sport', 'rassemblement', 'salon', 'festival', 'ceremonie', 'course', 'autre']),
      'debut', v_start, 'fin', v_end,
      'lieu', private.dm_text(p, 'lieu', 'Lieu', 3, 200),
      'participants', private.dm_int(p, 'participants', 'Participants attendus', 1, 100000, true),
      'organisateur', v_org,
      'structure', private.dm_text(p, 'structure', 'Nom de la structure', case when v_org = 'particulier' then 0 else 2 end, 120),
      'description', private.dm_text(p, 'description', 'Description', 20, 4000),
      'securite', private.dm_text(p, 'securite', 'Mesures de sécurité prévues', 0, 2000),
      'besoins', v_needs,
      'contact', private.dm_text(p, 'contact', 'Moyen de contact en jeu', 0, 120));
  elsif p_kind = 'suggestion' then
    title := private.dm_text(p, 'titre', 'Idée d''événement', 3, 120);
    data := jsonb_build_object(
      'titre', title,
      'type', private.dm_choice(p, 'type', 'Type d''événement', array['concert', 'sport', 'rassemblement', 'salon', 'festival', 'ceremonie', 'course', 'autre']),
      'description', private.dm_text(p, 'description', 'Description', 20, 4000),
      'periode', private.dm_text(p, 'periode', 'Période souhaitée', 0, 120),
      'lieu', private.dm_text(p, 'lieu', 'Lieu suggéré', 0, 200),
      'public', private.dm_text(p, 'public', 'Public visé', 0, 200));
  else
    raise exception 'Type de démarche inconnu' using errcode = '22023';
  end if;
  data := jsonb_strip_nulls(data);
end $$;

-- Nom du demandeur : identité vérifiée si elle existe (obligatoire pour une
-- création d'entreprise ou un événement), sinon nom du compte.
create or replace function private.demarche_requester(p_kind text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare i public.citizen_identities;
begin
  perform private.contact_require_account();
  select * into i from public.citizen_identities where profile_id = auth.uid();
  if i.status = 'verifie' then
    return trim(split_part(i.first_name, ',', 1)) || ' ' || i.last_name;
  end if;
  if p_kind <> 'suggestion' then
    raise exception 'Finalisez votre compte (carte d''identité vérifiée) pour déposer cette demande' using errcode = '42501';
  end if;
  return private.contact_person_name(auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- Demandeur
-- ---------------------------------------------------------------------------
create or replace function public.demarche_submit(p_kind text, p_data jsonb, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_label text; v_title text; v_data jsonb; v_files jsonb; v_id uuid; v_ref text;
  v_kind_label text := case p_kind when 'entreprise' then 'Création d''entreprise' when 'evenement' then 'Organisation d''événement' else 'Suggestion d''événement' end;
begin
  v_label := private.demarche_requester(p_kind);
  select n.title, n.data into v_title, v_data from private.demarche_normalize(p_kind, p_data) n;
  v_files := private.check_attachments(p_attachments);
  perform pg_advisory_xact_lock(hashtext('demarche_' || auth.uid()::text));
  if (select count(*) from public.citizen_demarches where requester_id = auth.uid() and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Limite atteinte : 5 démarches par jour. Réessayez demain.' using errcode = '54000';
  end if;
  if p_kind = 'entreprise' and exists (select 1 from public.citizen_demarches where kind = 'entreprise' and status in ('deposee', 'instruction', 'complement')
     and lower(title) = lower(v_title)) then
    raise exception 'Une demande de création est déjà en cours pour « % »', v_title using errcode = '23505';
  end if;
  v_ref := private.new_ref(case p_kind when 'entreprise' then 'DE' when 'evenement' then 'EV' else 'SG' end);
  insert into public.citizen_demarches(ref, kind, requester_id, requester_label, title, data, requester_read_at)
  values (v_ref, p_kind, auth.uid(), v_label, v_title, v_data, now())
  returning id into v_id;
  insert into public.citizen_demarche_messages(demarche_id, from_staff, author_id, author_name, body, attachments)
  values (v_id, false, auth.uid(), v_label, 'Demande déposée.', v_files);
  perform private.notify_perm('contact.manage', 'contact', v_kind_label || ' : ' || v_title, v_label || ' — ' || v_ref,
    '/demarches?id=' || v_id, 'normal', 'citizen_demarches', v_id::text, 'demarche_new_' || v_id);
  if p_kind = 'entreprise' then
    perform private.notify_perm('companies.manage', 'contact', v_kind_label || ' : ' || v_title, v_label || ' — ' || v_ref,
      '/demarches?id=' || v_id, 'normal', 'citizen_demarches', v_id::text, 'demarche_new_' || v_id);
  end if;
  perform private.audit('demarche_submit', 'citizen_demarches', v_id::text, null, jsonb_build_object('kind', p_kind, 'title', v_title), 'demarches');
  return v_id;
end $$;

create or replace function public.demarche_reply(p_id uuid, p_body text, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches; v_staff boolean; v_files jsonb; v_id uuid; v_name text;
begin
  select * into d from public.citizen_demarches where id = p_id for update;
  if d.id is null then raise exception 'Démarche introuvable' using errcode = 'P0002'; end if;
  v_staff := d.requester_id <> auth.uid() and private.demarche_staff(d.kind);
  if d.requester_id <> auth.uid() and not v_staff then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if d.status = 'annulee' then raise exception 'Démarche annulée' using errcode = '22023'; end if;
  if coalesce(length(trim(p_body)), 0) < 1 then raise exception 'Le message est vide' using errcode = '22023'; end if;
  if length(trim(p_body)) > 4000 then raise exception 'Message : 4 000 caractères au plus' using errcode = '22023'; end if;
  v_files := private.check_attachments(p_attachments);
  v_name := case when v_staff then private.actor_name() else d.requester_label end;
  insert into public.citizen_demarche_messages(demarche_id, from_staff, author_id, author_name, body, attachments)
  values (p_id, v_staff, auth.uid(), v_name, trim(p_body), v_files) returning id into v_id;
  update public.citizen_demarches set last_message_at = now(), updated_at = now(),
    status = case when not v_staff and status = 'complement' then 'instruction' else status end,
    requester_read_at = case when v_staff then requester_read_at else now() end,
    staff_read_at = case when v_staff then now() else staff_read_at end
   where id = p_id;
  if v_staff then
    perform private.notify(d.requester_id, 'contact', 'Votre démarche « ' || d.title || ' »', 'Message de la Préfecture : ' || left(trim(p_body), 180),
      '/citoyens/demarches?id=' || p_id, 'normal', 'citizen_demarches', p_id::text);
  elsif d.assigned_to is not null then
    perform private.notify(d.assigned_to, 'contact', 'Démarche « ' || d.title || ' »', d.requester_label || ' — ' || left(trim(p_body), 160),
      '/demarches?id=' || p_id, 'normal', 'citizen_demarches', p_id::text);
  else
    perform private.notify_perm('contact.manage', 'contact', 'Démarche « ' || d.title || ' »', d.requester_label || ' — ' || left(trim(p_body), 160),
      '/demarches?id=' || p_id, 'normal', 'citizen_demarches', p_id::text);
  end if;
  return v_id;
end $$;

create or replace function public.demarche_cancel(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches;
begin
  select * into d from public.citizen_demarches where id = p_id for update;
  if d.id is null or d.requester_id <> auth.uid() then raise exception 'Démarche introuvable' using errcode = 'P0002'; end if;
  if d.status not in ('deposee', 'instruction', 'complement') then raise exception 'Cette démarche est déjà close' using errcode = '22023'; end if;
  update public.citizen_demarches set status = 'annulee', updated_at = now(), decided_at = now(), decided_by_name = d.requester_label,
    decision_note = coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'Annulée par le demandeur') where id = p_id;
  perform private.audit('demarche_cancel', 'citizen_demarches', p_id::text, null, null, 'demarches', p_reason);
end $$;

create or replace function public.demarche_mark_read(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches;
begin
  select * into d from public.citizen_demarches where id = p_id;
  if d.id is null then return; end if;
  if d.requester_id = auth.uid() then update public.citizen_demarches set requester_read_at = now() where id = p_id;
  elsif private.demarche_staff(d.kind) then update public.citizen_demarches set staff_read_at = now() where id = p_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Préfecture
-- ---------------------------------------------------------------------------
create or replace function public.demarche_inbox()
returns table (id uuid, ref text, kind text, title text, status text, requester_label text, discord_username text,
  assigned_name text, created_at timestamptz, last_message_at timestamptz, unread boolean, company_id uuid)
language sql stable security definer set search_path = '' as $$
  select d.id, d.ref, d.kind, d.title, d.status, d.requester_label, p.discord_username, d.assigned_name, d.created_at, d.last_message_at,
    (d.staff_read_at is null or exists (select 1 from public.citizen_demarche_messages m where m.demarche_id = d.id and not m.from_staff and m.created_at > d.staff_read_at)),
    d.company_id
  from public.citizen_demarches d left join public.profiles p on p.id = d.requester_id
  where private.demarche_staff(d.kind)
  order by d.last_message_at desc
$$;

create or replace function public.demarche_take(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches;
begin
  select * into d from public.citizen_demarches where id = p_id for update;
  if d.id is null then raise exception 'Démarche introuvable' using errcode = 'P0002'; end if;
  if not private.demarche_staff(d.kind) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if d.status not in ('deposee', 'instruction', 'complement') then raise exception 'Cette démarche est close' using errcode = '22023'; end if;
  update public.citizen_demarches set assigned_to = auth.uid(), assigned_name = private.actor_name(), updated_at = now(),
    status = case when status = 'deposee' then 'instruction' else status end where id = p_id;
  if d.status = 'deposee' then
    perform private.notify(d.requester_id, 'contact', 'Démarche en cours d''instruction', '« ' || d.title || ' » est prise en charge par la Préfecture.',
      '/citoyens/demarches?id=' || p_id, 'normal', 'citizen_demarches', p_id::text);
  end if;
end $$;

-- Statuts : instruction, complement (motif), acceptee, refusee (motif).
create or replace function public.demarche_decide(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_label text;
begin
  select * into d from public.citizen_demarches where id = p_id for update;
  if d.id is null then raise exception 'Démarche introuvable' using errcode = 'P0002'; end if;
  if not private.demarche_staff(d.kind) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if d.status not in ('deposee', 'instruction', 'complement') then raise exception 'Cette démarche est close' using errcode = '22023'; end if;
  if p_status not in ('instruction', 'complement', 'acceptee', 'refusee') then raise exception 'Statut invalide' using errcode = '22023'; end if;
  if p_status in ('complement', 'refusee') and v_note is null then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  if v_note is not null and length(v_note) > 2000 then raise exception 'Motif : 2 000 caractères au plus' using errcode = '22023'; end if;
  update public.citizen_demarches set status = p_status, updated_at = now(), last_message_at = now(),
    assigned_to = coalesce(assigned_to, auth.uid()), assigned_name = coalesce(assigned_name, private.actor_name()),
    decision_note = case when p_status in ('acceptee', 'refusee') then v_note else decision_note end,
    decided_at = case when p_status in ('acceptee', 'refusee') then now() end,
    decided_by_name = case when p_status in ('acceptee', 'refusee') then private.actor_name() end,
    staff_read_at = now()
   where id = p_id;
  v_label := case p_status
    when 'instruction' then 'Démarche en cours d''instruction'
    when 'complement' then 'Complément demandé'
    when 'acceptee' then case when d.kind = 'suggestion' then 'Suggestion retenue' else 'Demande acceptée' end
    else case when d.kind = 'suggestion' then 'Suggestion non retenue' else 'Demande refusée' end end;
  insert into public.citizen_demarche_messages(demarche_id, from_staff, author_id, author_name, body)
  values (p_id, true, auth.uid(), private.actor_name(), v_label || coalesce(' : ' || v_note, '.'));
  perform private.notify(d.requester_id, 'contact', v_label, '« ' || d.title || ' »' || coalesce(' — ' || left(v_note, 180), ''),
    '/citoyens/demarches?id=' || p_id, case when p_status = 'complement' then 'high' else 'normal' end, 'citizen_demarches', p_id::text);
  perform private.audit('demarche_decide', 'citizen_demarches', p_id::text, jsonb_build_object('status', d.status),
    jsonb_build_object('status', p_status), 'demarches', v_note);
end $$;

-- Création de l'entreprise depuis la demande : le demandeur en devient dirigeant.
create or replace function public.demarche_create_company(p_id uuid, p_name text, p_activity text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.citizen_demarches; v_discord text; v_company uuid;
begin
  perform private.require_perm('companies.manage');
  select * into d from public.citizen_demarches where id = p_id for update;
  if d.id is null or d.kind <> 'entreprise' then raise exception 'Demande de création introuvable' using errcode = 'P0002'; end if;
  if d.status not in ('deposee', 'instruction', 'complement') then raise exception 'Cette démarche est close' using errcode = '22023'; end if;
  select discord_id into v_discord from public.profiles where id = d.requester_id;
  if v_discord is null then raise exception 'Le compte du demandeur n''a pas d''identifiant Discord' using errcode = '22023'; end if;
  if coalesce(length(trim(p_name)), 0) < 2 then raise exception 'Nom de l''entreprise obligatoire' using errcode = '22023'; end if;
  v_company := public.company_create(trim(p_name), nullif(trim(coalesce(p_activity, '')), ''), v_discord, d.requester_label, 'auto', null,
    'Demande de création ' || d.ref);
  update public.citizen_demarches set company_id = v_company where id = p_id;
  perform public.demarche_decide(p_id, 'acceptee',
    coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Entreprise « ' || trim(p_name) || ' » créée ; vous en êtes le dirigeant.'));
  perform private.notify(d.requester_id, 'contact', 'Votre entreprise est créée', '« ' || trim(p_name) || ' » : retrouvez-la dans votre espace.',
    '/entreprise/' || v_company, 'high', 'companies', v_company::text);
  return v_company;
end $$;

revoke all on function public.demarche_submit(text, jsonb, jsonb), public.demarche_reply(uuid, text, jsonb), public.demarche_cancel(uuid, text),
  public.demarche_mark_read(uuid), public.demarche_inbox(), public.demarche_take(uuid), public.demarche_decide(uuid, text, text),
  public.demarche_create_company(uuid, text, text, text) from public, anon;
grant execute on function public.demarche_submit(text, jsonb, jsonb), public.demarche_reply(uuid, text, jsonb), public.demarche_cancel(uuid, text),
  public.demarche_mark_read(uuid), public.demarche_inbox(), public.demarche_take(uuid), public.demarche_decide(uuid, text, text),
  public.demarche_create_company(uuid, text, text, text) to authenticated;
revoke all on function private.demarche_normalize(text, jsonb), private.demarche_requester(text) from public, anon, authenticated;

update public.permissions set description = 'Lire et répondre aux messages envoyés depuis l''espace Contact, et instruire les démarches de l''espace citoyen (création d''entreprise, organisation et suggestion d''événement).'
 where code = 'contact.manage';
