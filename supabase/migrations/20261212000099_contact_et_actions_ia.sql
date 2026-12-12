-- =============================================================================
-- 0099 — Espace Contact et actions proposées par l'assistant.
--  * Contact : un citoyen, une entreprise (dirigeant/gérant) ou un service
--    public (membre du compte budgétaire) écrit à la Préfecture (service
--    destinataire au choix). Fil de discussion avec réponses, clôture,
--    lecture ; traité par les personnes ayant « contact.manage ».
--    Les autres dirigeants de l'entreprise / membres du service voient aussi
--    les échanges de leur organisation.
--  * Rendez-vous : les demandes de rendez-vous peuvent être faites au nom
--    d'une entreprise ou d'un service public (même circuit que les citoyens).
--  * Assistant : un message de l'assistant peut porter une action proposée
--    (explication + paramètres) ; la personne la confirme ou l'annule, et le
--    site l'exécute avec SES droits. Le résultat est noté dans la conversation.
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('contact.manage', 'Contact', 'Traiter les messages de contact',
   'Lire et répondre aux messages envoyés par les citoyens, entreprises et services publics depuis l''espace Contact.', false)
on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.contact_threads (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  requester_id uuid not null references public.profiles(id) on delete cascade,
  as_kind text not null check (as_kind in ('citoyen', 'entreprise', 'service')),
  company_id uuid references public.companies(id) on delete cascade,
  budget_account_id uuid references public.budget_accounts(id) on delete cascade,
  requester_label text not null check (length(requester_label) between 1 and 160),
  service_id uuid references public.services(id) on delete set null,
  subject text not null check (length(subject) between 3 and 150),
  status text not null default 'attente' check (status in ('attente', 'repondu', 'clos')),
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_name text,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  requester_read_at timestamptz,
  staff_read_at timestamptz,
  closed_at timestamptz,
  closed_by_name text,
  check ((as_kind = 'entreprise') = (company_id is not null)),
  check ((as_kind = 'service') = (budget_account_id is not null))
);
create index contact_threads_requester_idx on public.contact_threads(requester_id, last_message_at desc);
create index contact_threads_status_idx on public.contact_threads(status, last_message_at desc);

create table public.contact_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.contact_threads(id) on delete cascade,
  from_staff boolean not null,
  author_id uuid references public.profiles(id) on delete set null,
  author_name text,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default clock_timestamp()
);
create index contact_messages_thread_idx on public.contact_messages(thread_id, created_at);

-- Demandeur, ou autre dirigeant / membre de l'organisation au nom de laquelle il écrit.
create or replace function private.contact_is_party(p_requester uuid, p_company uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (p_requester = auth.uid()
    or (p_company is not null and private.has_company_access(p_company))
    or (p_account is not null and private.is_budget_member(p_account)))
$$;

create or replace function private.contact_can_see(p_thread uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contact_threads t where t.id = p_thread
    and (private.has_perm('contact.manage') or private.contact_is_party(t.requester_id, t.company_id, t.budget_account_id)))
$$;

alter table public.contact_threads enable row level security;
alter table public.contact_messages enable row level security;
revoke all on public.contact_threads, public.contact_messages from anon, authenticated;
grant select on public.contact_threads, public.contact_messages to authenticated;
create policy contact_threads_read on public.contact_threads for select to authenticated
  using (private.has_perm('contact.manage') or private.contact_is_party(requester_id, company_id, budget_account_id));
create policy contact_messages_read on public.contact_messages for select to authenticated
  using (private.contact_can_see(thread_id));

-- -----------------------------------------------------------------------------
-- Identités possibles (« au nom de ») et services destinataires
-- -----------------------------------------------------------------------------
create or replace function private.contact_person_name(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select initcap(trim(split_part(i.first_name, ',', 1))) || ' ' || i.last_name from public.citizen_identities i where i.profile_id = p_user and i.status = 'verifie'),
    (select coalesce(nullif(trim(p.rp_name), ''), nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''), p.discord_username, 'Compte Discord') from public.profiles p where p.id = p_user))
$$;

create or replace function private.contact_require_account()
returns void language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if auth.uid() is null then raise exception 'Connectez-vous avec Discord' using errcode = '42501'; end if;
  select status into v from public.profiles where id = auth.uid();
  if v is null or v not in ('pending', 'approved') then raise exception 'Votre compte ne permet pas de contacter la Préfecture' using errcode = '42501'; end if;
end $$;

create or replace function public.contact_identities()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.contact_require_account();
  return jsonb_build_array(jsonb_build_object('kind', 'citoyen', 'id', null, 'label', private.contact_person_name(auth.uid())))
    || coalesce((select jsonb_agg(jsonb_build_object('kind', 'entreprise', 'id', c.id, 'label', c.name) order by c.name)
         from public.companies c where private.has_company_access(c.id)), '[]'::jsonb)
    || coalesce((select jsonb_agg(jsonb_build_object('kind', 'service', 'id', b.id, 'label', b.name) order by b.sort_order, b.name)
         from public.budget_accounts b where b.active and private.is_budget_member(b.id)), '[]'::jsonb);
end $$;

create or replace function public.contact_services()
returns table(id uuid, name text) language sql stable security definer set search_path = '' as $$
  select s.id, s.name from public.services s where s.active and s.removed_at is null order by s.sort_order, s.name
$$;

-- Vérifie l'identité choisie et renvoie le libellé du demandeur.
create or replace function private.contact_as(p_kind text, p_org uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v text;
begin
  if p_kind = 'citoyen' then return private.contact_person_name(auth.uid());
  elsif p_kind = 'entreprise' then
    if p_org is null or not private.has_company_access(p_org) then raise exception 'Vous ne représentez pas cette entreprise' using errcode = '42501'; end if;
    select name into v from public.companies where id = p_org;
  elsif p_kind = 'service' then
    if p_org is null or not private.is_budget_member(p_org) then raise exception 'Vous ne représentez pas ce service public' using errcode = '42501'; end if;
    select name into v from public.budget_accounts where id = p_org;
  else raise exception 'Identité invalide' using errcode = '22023';
  end if;
  return v;
end $$;

create or replace function private.contact_link(p_requester uuid, p_thread uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case when (select access_kind from public.profiles where id = p_requester) = 'citoyen'
    then '/citoyens/contact?id=' else '/contact?id=' end || p_thread::text
$$;

-- -----------------------------------------------------------------------------
-- Actions
-- -----------------------------------------------------------------------------
create or replace function public.contact_send(p_kind text, p_org uuid, p_service uuid, p_subject text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_label text; v_service text;
begin
  perform private.contact_require_account();
  v_label := private.contact_as(p_kind, case when p_kind = 'citoyen' then null else p_org end);
  if coalesce(length(trim(p_subject)), 0) < 3 then raise exception 'Indiquez l''objet du message' using errcode = '22023'; end if;
  if length(trim(p_subject)) > 150 then raise exception 'Objet : 150 caractères au plus' using errcode = '22023'; end if;
  if coalesce(length(trim(p_body)), 0) < 1 then raise exception 'Le message est vide' using errcode = '22023'; end if;
  if length(trim(p_body)) > 4000 then raise exception 'Message : 4 000 caractères au plus' using errcode = '22023'; end if;
  if p_service is not null then
    select name into v_service from public.services where id = p_service and active and removed_at is null;
    if v_service is null then raise exception 'Service destinataire introuvable' using errcode = '22023'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('contact_' || auth.uid()::text));
  if (select count(*) from public.contact_threads where requester_id = auth.uid() and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Limite atteinte : 5 nouveaux messages par jour. Répondez dans un échange existant ou réessayez demain.' using errcode = '54000';
  end if;
  insert into public.contact_threads(ref, requester_id, as_kind, company_id, budget_account_id, requester_label, service_id, subject)
  values (private.new_ref('CT'), auth.uid(), p_kind, case when p_kind = 'entreprise' then p_org end, case when p_kind = 'service' then p_org end,
    v_label, p_service, trim(p_subject))
  returning id into v_id;
  insert into public.contact_messages(thread_id, from_staff, author_id, author_name, body)
  values (v_id, false, auth.uid(), private.contact_person_name(auth.uid()), trim(p_body));
  update public.contact_threads set requester_read_at = clock_timestamp() where id = v_id;
  perform private.notify_perm('contact.manage', 'contact', 'Nouveau message de contact : ' || trim(p_subject),
    v_label || coalesce(' → ' || v_service, '') || ' — ' || left(trim(p_body), 160), '/contacts?id=' || v_id, 'normal', 'contact_threads', v_id::text);
  return v_id;
end $$;

create or replace function public.contact_reply(p_thread uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.contact_threads; v_staff boolean; v_party boolean; v_id uuid; r uuid;
begin
  perform private.contact_require_account();
  select * into t from public.contact_threads where id = p_thread for update;
  if t.id is null then raise exception 'Échange introuvable' using errcode = 'P0002'; end if;
  v_party := private.contact_is_party(t.requester_id, t.company_id, t.budget_account_id);
  v_staff := private.has_perm('contact.manage') and not v_party;
  if not v_staff and not v_party then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if coalesce(length(trim(p_body)), 0) < 1 then raise exception 'Le message est vide' using errcode = '22023'; end if;
  if length(trim(p_body)) > 4000 then raise exception 'Message : 4 000 caractères au plus' using errcode = '22023'; end if;
  if (select count(*) from public.contact_messages where author_id = auth.uid() and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Trop de messages en peu de temps : patientez un peu' using errcode = '54000';
  end if;
  insert into public.contact_messages(thread_id, from_staff, author_id, author_name, body)
  values (p_thread, v_staff, auth.uid(), case when v_staff then private.actor_name() else private.contact_person_name(auth.uid()) end, trim(p_body))
  returning id into v_id;
  if v_staff then
    update public.contact_threads set status = 'repondu', last_message_at = now(), staff_read_at = clock_timestamp(), closed_at = null, closed_by_name = null,
      assigned_to = coalesce(assigned_to, auth.uid()), assigned_name = coalesce(assigned_name, private.actor_name()) where id = p_thread;
    perform private.notify(t.requester_id, 'contact', 'Réponse de la Préfecture : ' || t.subject, left(trim(p_body), 200),
      private.contact_link(t.requester_id, p_thread), 'normal', 'contact_threads', p_thread::text);
  else
    update public.contact_threads set status = 'attente', last_message_at = now(), requester_read_at = clock_timestamp(), closed_at = null, closed_by_name = null where id = p_thread;
    if t.assigned_to is not null then
      perform private.notify(t.assigned_to, 'contact', 'Nouveau message : ' || t.subject, t.requester_label || ' — ' || left(trim(p_body), 160),
        '/contacts?id=' || p_thread, 'normal', 'contact_threads', p_thread::text);
    else
      perform private.notify_perm('contact.manage', 'contact', 'Nouveau message : ' || t.subject, t.requester_label || ' — ' || left(trim(p_body), 160),
        '/contacts?id=' || p_thread, 'normal', 'contact_threads', p_thread::text);
    end if;
    if t.requester_id <> auth.uid() then
      perform private.notify(t.requester_id, 'contact', 'Nouveau message dans « ' || t.subject || ' »', left(trim(p_body), 200),
        private.contact_link(t.requester_id, p_thread), 'normal', 'contact_threads', p_thread::text);
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.contact_close(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.contact_threads; v_party boolean;
begin
  perform private.contact_require_account();
  select * into t from public.contact_threads where id = p_thread for update;
  if t.id is null then raise exception 'Échange introuvable' using errcode = 'P0002'; end if;
  v_party := private.contact_is_party(t.requester_id, t.company_id, t.budget_account_id);
  if not v_party and not private.has_perm('contact.manage') then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if t.status = 'clos' then return; end if;
  update public.contact_threads set status = 'clos', closed_at = now(), closed_by_name = private.actor_name() where id = p_thread;
  if not v_party then
    perform private.notify(t.requester_id, 'contact', 'Échange clos : ' || t.subject, 'La Préfecture a clos cet échange. Vous pouvez y répondre pour le rouvrir.',
      private.contact_link(t.requester_id, p_thread), 'low', 'contact_threads', p_thread::text);
  end if;
end $$;

create or replace function public.contact_take(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_perm('contact.manage');
  update public.contact_threads set assigned_to = auth.uid(), assigned_name = private.actor_name() where id = p_thread;
  if not found then raise exception 'Échange introuvable' using errcode = 'P0002'; end if;
end $$;

create or replace function public.contact_mark_read(p_thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.contact_threads;
begin
  select * into t from public.contact_threads where id = p_thread;
  if t.id is null then return; end if;
  if private.contact_is_party(t.requester_id, t.company_id, t.budget_account_id) then
    update public.contact_threads set requester_read_at = clock_timestamp() where id = p_thread;
  elsif private.has_perm('contact.manage') then
    update public.contact_threads set staff_read_at = clock_timestamp() where id = p_thread;
  end if;
end $$;

-- Échanges de la personne (et de ses organisations), du plus récent au plus ancien.
create or replace function public.contact_my_threads()
returns table(id uuid, ref text, as_kind text, requester_label text, requester_name text, service text, subject text, status text,
  created_at timestamptz, last_message_at timestamptz, unread boolean, mine boolean)
language sql stable security definer set search_path = '' as $$
  select t.id, t.ref, t.as_kind, t.requester_label, private.contact_person_name(t.requester_id), s.name, t.subject, t.status, t.created_at, t.last_message_at,
    exists (select 1 from public.contact_messages m where m.thread_id = t.id and m.from_staff and m.created_at > coalesce(t.requester_read_at, '-infinity')),
    t.requester_id = auth.uid()
  from public.contact_threads t left join public.services s on s.id = t.service_id
  where private.contact_is_party(t.requester_id, t.company_id, t.budget_account_id)
  order by t.last_message_at desc
  limit 200
$$;

-- Boîte de réception de la Préfecture.
create or replace function public.contact_inbox()
returns table(id uuid, ref text, as_kind text, requester_label text, requester_name text, discord_username text, service_id uuid, service text,
  subject text, status text, assigned_name text, created_at timestamptz, last_message_at timestamptz, unread boolean, messages int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('contact.manage');
  return query
  select t.id, t.ref, t.as_kind, t.requester_label, private.contact_person_name(t.requester_id), p.discord_username, t.service_id, s.name,
    t.subject, t.status, t.assigned_name, t.created_at, t.last_message_at,
    exists (select 1 from public.contact_messages m where m.thread_id = t.id and not m.from_staff and m.created_at > coalesce(t.staff_read_at, '-infinity')),
    (select count(*)::int from public.contact_messages m where m.thread_id = t.id)
  from public.contact_threads t left join public.services s on s.id = t.service_id left join public.profiles p on p.id = t.requester_id
  order by (t.status = 'attente') desc, t.last_message_at desc
  limit 500;
end $$;

-- -----------------------------------------------------------------------------
-- Rendez-vous au nom d'une entreprise ou d'un service public
-- -----------------------------------------------------------------------------
alter table public.citizen_appointments
  add column if not exists as_kind text not null default 'citoyen' check (as_kind in ('citoyen', 'entreprise', 'service')),
  add column if not exists company_id uuid references public.companies(id) on delete set null,
  add column if not exists budget_account_id uuid references public.budget_accounts(id) on delete set null,
  add column if not exists on_behalf text;

create or replace function public.contact_appointment_request(p_agent uuid, p_start timestamptz, p_reason text, p_kind text default 'citoyen', p_org uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_label text; v_dur int; v_id uuid; v_problem text; p public.profiles; v_first text; v_last text;
begin
  if coalesce(p_kind, 'citoyen') = 'citoyen' then return public.citizen_appointment_request(p_agent, p_start, p_reason); end if;
  perform private.contact_require_account();
  v_label := private.contact_as(p_kind, p_org);
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Indiquez le motif du rendez-vous' using errcode = '22023'; end if;
  if (select count(*) from public.citizen_appointments where citizen_id = v_uid and status in ('en_attente', 'contre_proposition')) >= 3 then
    raise exception 'Vous avez déjà 3 demandes en attente : patientez ou annulez-en une' using errcode = '22023';
  end if;
  select slot_minutes into v_dur from public.availability_settings where agent_id = p_agent;
  if not exists (select 1 from public.citizen_free_slots(p_agent, (p_start at time zone 'Europe/Paris')::date) s where s.starts_at = p_start) then
    v_problem := coalesce(private.appointment_conflict(p_agent, p_start, p_start + make_interval(mins => coalesce(v_dur, 30)), null),
      private.availability_problem(p_agent, p_start, p_start + make_interval(mins => coalesce(v_dur, 30))));
    raise exception 'Ce créneau n''est plus disponible%', coalesce(' (' || v_problem || ')', '') using errcode = '22023';
  end if;
  select * into p from public.profiles where id = v_uid;
  v_first := coalesce(nullif(trim(p.first_name), ''), nullif(split_part(trim(coalesce(p.rp_name, '')), ' ', 1), ''), p.discord_username, 'Inconnu');
  v_last := coalesce(nullif(trim(p.last_name), ''), nullif(trim(substr(trim(coalesce(p.rp_name, '')), length(split_part(trim(coalesce(p.rp_name, '')), ' ', 1)) + 1)), ''), '—');
  insert into public.citizen_appointments(ref, citizen_id, citizen_last_name, citizen_first_name, agent_id, reason, requested_start, duration_minutes,
    as_kind, company_id, budget_account_id, on_behalf)
  values (private.new_ref('RC'), v_uid, v_last, v_first, p_agent, trim(p_reason), p_start, coalesce(v_dur, 30),
    p_kind, case when p_kind = 'entreprise' then p_org end, case when p_kind = 'service' then p_org end, v_label)
  returning id into v_id;
  perform private.citizen_appt_log(v_id, 'demande');
  perform private.notify(private.agent_profile(p_agent), 'calendrier', 'Demande de rendez-vous : ' || v_label || ' (' || v_first || ' ' || v_last || ')',
    private.paris_dt(p_start) || ' — ' || trim(p_reason), '/rendez-vous-citoyens?id=' || v_id, 'high', 'citizen_appointments', v_id::text);
  return v_id;
end $$;

drop function if exists public.citizen_my_appointments();
create function public.citizen_my_appointments()
returns table(id uuid, ref text, agent_name text, service text, reason text, requested_start timestamptz, duration_minutes integer,
  proposed_start timestamptz, scheduled_start timestamptz, status text, agent_note text, history jsonb, created_at timestamptz, on_behalf text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.ref, private.agent_display(c.agent_id), s.name, c.reason, c.requested_start, c.duration_minutes, c.proposed_start,
    c.scheduled_start, c.status, c.agent_note, c.history, c.created_at, c.on_behalf
  from public.citizen_appointments c join public.agents a on a.id = c.agent_id left join public.services s on s.id = a.service_id
  where c.citizen_id = auth.uid()
  order by c.created_at desc
  limit 100
$$;

drop function if exists public.citizen_appointments_inbox();
create function public.citizen_appointments_inbox()
returns table(id uuid, ref text, citizen_name text, discord_username text, agent_id uuid, agent_name text, reason text, requested_start timestamptz,
  duration_minutes integer, proposed_start timestamptz, scheduled_start timestamptz, status text, agent_note text, appointment_id uuid, history jsonb,
  created_at timestamptz, mine boolean, birth_date date, id_number text, identity_verified boolean, as_kind text, on_behalf text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.ref, c.citizen_first_name || ' ' || c.citizen_last_name, p.discord_username, c.agent_id, private.agent_display(c.agent_id), c.reason,
    c.requested_start, c.duration_minutes, c.proposed_start, c.scheduled_start, c.status, c.agent_note, c.appointment_id, c.history, c.created_at,
    private.is_my_agent_id(c.agent_id), ci.birth_date, ci.id_number, coalesce(ci.status = 'verifie', false), c.as_kind, c.on_behalf
  from public.citizen_appointments c left join public.profiles p on p.id = c.citizen_id
  left join public.citizen_identities ci on ci.profile_id = c.citizen_id
  where (private.is_my_agent_id(c.agent_id) and private.has_perm('citizens.requests')) or private.has_any_perm(array['calendar.read', 'calendar.write'])
  order by (c.status = 'en_attente') desc, c.created_at desc
  limit 300
$$;

-- -----------------------------------------------------------------------------
-- Assistant : actions proposées
-- -----------------------------------------------------------------------------
alter table public.chat_messages
  add column if not exists action jsonb check (action is null or jsonb_typeof(action) = 'object'),
  add column if not exists action_status text check (action_status is null or action_status in ('propose', 'fait', 'annule', 'echec'));

drop function if exists public.chat_bot_post(uuid, text, text, text);
create function public.chat_bot_post(p_conv uuid, p_body text, p_source text default 'faq', p_error text default null, p_action jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_id uuid;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or c.status <> 'bot' then return null; end if;
  insert into public.chat_bot_log(source, error) values (case when p_source = 'ia' then 'ia' else 'faq' end, left(p_error, 300));
  delete from public.chat_bot_log where created_at < now() - interval '30 days';
  v_id := private.chat_post(p_conv, 'bot', left(trim(p_body), 3500), p_action is null);
  if p_action is not null and jsonb_typeof(p_action) = 'object' and length(p_action::text) <= 8000 then
    update public.chat_messages set action = p_action, action_status = 'propose' where id = v_id;
  end if;
  return v_id;
end $$;

-- La personne confirme (après exécution par le site), annule ou signale l'échec d'une action.
create or replace function public.chat_action_set(p_message uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; c public.chat_conversations; v_title text;
begin
  select * into m from public.chat_messages where id = p_message for update;
  select * into c from public.chat_conversations where id = m.conversation_id;
  if m.id is null or c.user_id is distinct from auth.uid() then raise exception 'Message introuvable' using errcode = 'P0002'; end if;
  if m.action is null or m.action_status <> 'propose' then raise exception 'Cette action a déjà été traitée' using errcode = '55000'; end if;
  if p_status not in ('fait', 'annule', 'echec') then raise exception 'Statut invalide' using errcode = '22023'; end if;
  update public.chat_messages set action_status = p_status where id = p_message;
  v_title := coalesce(m.action ->> 'titre', 'Action');
  perform private.chat_post(m.conversation_id, 'systeme', left(case p_status
    when 'fait' then 'Action effectuée : ' || v_title || coalesce(' — ' || nullif(trim(p_note), ''), '')
    when 'annule' then 'Action annulée : ' || v_title
    else 'Action non effectuée : ' || v_title || coalesce(' — ' || nullif(trim(p_note), ''), '') end, 1000));
end $$;

-- Le contexte transmis à l'assistant inclut les notes d'actions (effectuée / annulée).
create or replace function public.chat_bot_context(p_conv uuid, p_user uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations; v_last public.chat_messages;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or c.user_id is distinct from p_user then return jsonb_build_object('ok', false, 'reason', 'introuvable'); end if;
  if c.status <> 'bot' then return jsonb_build_object('ok', false, 'reason', 'conseiller'); end if;
  select * into v_last from public.chat_messages where conversation_id = p_conv and sender <> 'systeme' order by created_at desc limit 1;
  if v_last.sender is distinct from 'user' then return jsonb_build_object('ok', false, 'reason', 'deja_repondu'); end if;
  if (select count(*) from public.chat_messages m join public.chat_conversations x on x.id = m.conversation_id
      where x.user_id = p_user and m.sender = 'bot' and m.created_at > now() - interval '1 hour') >= 60 then
    return jsonb_build_object('ok', false, 'reason', 'quota');
  end if;
  return jsonb_build_object('ok', true,
    'config', (select to_jsonb(k) - 'updated_by' from public.chat_config k),
    'online', private.chat_online(),
    'faq', coalesce((select jsonb_agg(jsonb_build_object('question', f.question, 'keywords', f.keywords, 'answer', f.answer, 'link', f.link) order by f.question)
      from public.chat_faq f where f.active), '[]'::jsonb),
    'messages', (select jsonb_agg(jsonb_build_object('sender', case when x.sender = 'systeme' then 'bot' else x.sender end,
        'body', case when x.sender = 'systeme' then '(' || x.body || ')' else x.body end) order by x.created_at)
      from (select * from public.chat_messages where conversation_id = p_conv
        and (sender in ('user', 'bot') or (sender = 'systeme' and body ~ '^Action ')) order by created_at desc limit 14) x));
end $$;

revoke all on function public.contact_identities(), public.contact_services(), public.contact_send(text, uuid, uuid, text, text),
  public.contact_reply(uuid, text), public.contact_close(uuid), public.contact_take(uuid), public.contact_mark_read(uuid),
  public.contact_my_threads(), public.contact_inbox(), public.contact_appointment_request(uuid, timestamptz, text, text, uuid),
  public.citizen_my_appointments(), public.citizen_appointments_inbox(), public.chat_action_set(uuid, text, text) from public;
grant execute on function public.contact_identities(), public.contact_services(), public.contact_send(text, uuid, uuid, text, text),
  public.contact_reply(uuid, text), public.contact_close(uuid), public.contact_take(uuid), public.contact_mark_read(uuid),
  public.contact_my_threads(), public.contact_inbox(), public.contact_appointment_request(uuid, timestamptz, text, text, uuid),
  public.citizen_my_appointments(), public.citizen_appointments_inbox(), public.chat_action_set(uuid, text, text) to authenticated;
revoke all on function public.chat_bot_post(uuid, text, text, text, jsonb), public.chat_bot_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_bot_post(uuid, text, text, text, jsonb), public.chat_bot_context(uuid, uuid) to service_role;
