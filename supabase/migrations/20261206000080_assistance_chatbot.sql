-- =============================================================================
-- 0080 — Assistance : chatbot et conseillers.
-- Une bulle en bas à droite de chaque page ouvre une conversation. L'assistant
-- automatique (Gemini si la clé est configurée, sinon les réponses automatiques)
-- répond et demande si la réponse convient ; sinon « Parler à un conseiller ».
-- Les conseillers (chat.conseiller) se déclarent en ligne et répondent depuis
-- l'Espace chatbot ; chat.admin (ou admin.settings) active ou retire la bulle,
-- l'assistant IA et gère les réponses automatiques.
-- La conversation reste ouverte même après une déconnexion ; une fois terminée
-- (par la personne ou le conseiller), sa transcription reste dans l'historique.
-- L'assistant n'a accès qu'au plan du site et aux réponses automatiques :
-- jamais aux données des personnes.
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('chat.conseiller', 'Assistance', 'Conseiller du chat d''assistance',
   'Se déclarer en ligne et répondre aux conversations transmises à un conseiller (Espace chatbot).', false),
  ('chat.admin', 'Assistance', 'Administrer le chatbot',
   'Activer ou retirer la bulle d''assistance, l''assistant IA, gérer les réponses automatiques et consulter les transcriptions.', true)
on conflict (code) do nothing;

create or replace function private.chat_is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_any_perm(array['chat.conseiller', 'chat.admin', 'admin.settings'])
$$;
create or replace function private.chat_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_any_perm(array['chat.admin', 'admin.settings'])
$$;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table if not exists public.chat_config (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  ai_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);
insert into public.chat_config(id) values (true) on conflict do nothing;

create table if not exists public.chat_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  user_name text not null,
  status text not null default 'bot' check (status in ('bot', 'attente', 'conseiller', 'clos')),
  assigned_to uuid references public.profiles(id) on delete set null,
  assigned_name text,
  escalated_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_by_name text,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  user_read_at timestamptz,
  staff_read_at timestamptz
);
create unique index if not exists chat_conversations_one_open on public.chat_conversations(user_id) where status <> 'clos';
create index if not exists chat_conversations_status on public.chat_conversations(status, last_message_at desc);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  sender text not null check (sender in ('user', 'bot', 'conseiller', 'systeme')),
  author_id uuid references public.profiles(id) on delete set null,
  author_name text,
  body text not null check (length(body) between 1 and 4000),
  ask_feedback boolean not null default false,
  feedback text check (feedback in ('oui', 'non')),
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists chat_messages_conv on public.chat_messages(conversation_id, created_at);

create table if not exists public.chat_presence (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available boolean not null default false,
  last_seen_at timestamptz not null default now()
);

create table if not exists public.chat_faq (
  id uuid primary key default gen_random_uuid(),
  question text not null check (length(trim(question)) between 3 and 300),
  keywords text not null default '',
  answer text not null check (length(trim(answer)) between 1 and 3000),
  link text check (link is null or link ~ '^/'),
  active boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.chat_config enable row level security;
alter table public.chat_conversations enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_presence enable row level security;
alter table public.chat_faq enable row level security;

drop policy if exists chat_conv_read on public.chat_conversations;
create policy chat_conv_read on public.chat_conversations for select to authenticated
  using (user_id = auth.uid() or private.chat_is_staff());
drop policy if exists chat_msg_read on public.chat_messages;
create policy chat_msg_read on public.chat_messages for select to authenticated
  using (exists (select 1 from public.chat_conversations c where c.id = conversation_id and (c.user_id = auth.uid() or private.chat_is_staff())));
drop policy if exists chat_faq_read on public.chat_faq;
create policy chat_faq_read on public.chat_faq for select to authenticated using (active or private.chat_is_admin());
revoke all on public.chat_config, public.chat_conversations, public.chat_messages, public.chat_presence, public.chat_faq from anon, authenticated;
grant select on public.chat_conversations, public.chat_messages, public.chat_faq to authenticated;

-- -----------------------------------------------------------------------------
-- État public : bulle affichée ? conseiller en ligne ?
-- -----------------------------------------------------------------------------
create or replace function private.chat_online() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_presence p
    where p.available and p.last_seen_at > now() - interval '3 minutes'
      and p.user_id in (select * from private.holders_of('chat.conseiller')))
$$;

create or replace function public.chat_public_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('enabled', c.enabled, 'ai_enabled', c.ai_enabled, 'online', private.chat_online())
  from public.chat_config c
$$;
grant execute on function public.chat_public_config() to anon, authenticated;

create or replace function private.chat_post(p_conv uuid, p_sender text, p_body text, p_ask boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.chat_messages(conversation_id, sender, author_id, author_name, body, ask_feedback)
  values (p_conv, p_sender, case when p_sender in ('user', 'conseiller') then auth.uid() end,
    case when p_sender in ('user', 'conseiller') then private.actor_name() end, p_body, p_ask)
  returning id into v_id;
  update public.chat_conversations set last_message_at = now() where id = p_conv;
  return v_id;
end $$;

create or replace function private.chat_get(p_conv uuid) returns public.chat_conversations
language plpgsql stable security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or not (c.user_id = auth.uid() or private.chat_is_staff()) then
    raise exception 'Conversation introuvable' using errcode = 'P0002';
  end if;
  return c;
end $$;

-- -----------------------------------------------------------------------------
-- Côté personne
-- -----------------------------------------------------------------------------
create or replace function public.chat_send(p_body text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_body text := trim(coalesce(p_body, ''));
begin
  if auth.uid() is null then raise exception 'Connectez-vous pour écrire' using errcode = '42501'; end if;
  if not (select enabled from public.chat_config) then raise exception 'L''assistance est désactivée' using errcode = '42501'; end if;
  if v_body = '' then raise exception 'Message vide' using errcode = '22023'; end if;
  if length(v_body) > 2000 then raise exception 'Message trop long (2 000 caractères au plus)' using errcode = '22023'; end if;
  if (select count(*) from public.chat_messages m where m.author_id = auth.uid() and m.sender = 'user' and m.created_at > now() - interval '1 minute') >= 10 then
    raise exception 'Trop de messages, patientez une minute' using errcode = '54000';
  end if;
  select * into c from public.chat_conversations where user_id = auth.uid() and status <> 'clos' for update;
  if c.id is null then
    insert into public.chat_conversations(user_id, user_name) values (auth.uid(), coalesce(private.actor_name(), 'Utilisateur'))
    returning * into c;
  end if;
  perform private.chat_post(c.id, 'user', v_body);
  update public.chat_conversations set user_read_at = now() where id = c.id;
  if c.status = 'conseiller' and c.assigned_to is not null then
    perform private.notify(c.assigned_to, 'assistance', 'Nouveau message de ' || c.user_name, left(v_body, 140), '/assistance?c=' || c.id, 'normal',
      'chat_conversations', c.id::text, 'chat-msg-' || c.id || '-' || to_char(now(), 'YYYYMMDDHH24MI'));
  end if;
  return jsonb_build_object('conversation', c.id, 'status', c.status);
end $$;

-- Réponse jugée satisfaisante (oui) ou non (non : transmise à un conseiller).
create or replace function public.chat_feedback(p_message uuid, p_ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.chat_messages; c public.chat_conversations;
begin
  select * into m from public.chat_messages where id = p_message;
  select * into c from public.chat_conversations where id = m.conversation_id;
  if m.id is null or c.user_id is distinct from auth.uid() or not m.ask_feedback then raise exception 'Message introuvable' using errcode = 'P0002'; end if;
  if m.feedback is not null then return; end if;
  update public.chat_messages set feedback = case when p_ok then 'oui' else 'non' end where id = p_message;
  if p_ok then
    perform private.chat_post(c.id, 'bot', 'Parfait ! N''hésitez pas si vous avez une autre question.');
  elsif c.status = 'bot' then
    perform public.chat_escalate(c.id);
  end if;
end $$;

create or replace function public.chat_escalate(p_conv uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_online boolean := private.chat_online();
begin
  select * into c from public.chat_conversations where id = p_conv for update;
  if c.id is null or c.user_id is distinct from auth.uid() then raise exception 'Conversation introuvable' using errcode = 'P0002'; end if;
  if c.status <> 'bot' then return jsonb_build_object('status', c.status, 'online', v_online); end if;
  update public.chat_conversations set status = 'attente', escalated_at = now() where id = p_conv;
  perform private.chat_post(p_conv, 'systeme', case when v_online
    then 'Un conseiller est en ligne : il va vous répondre dans quelques instants.'
    else 'Tous nos conseillers sont hors ligne, ils vous répondront plus tard. Vous pouvez fermer cette fenêtre : la conversation reste ouverte.' end);
  perform private.notify_perm('chat.conseiller', 'assistance', c.user_name || ' demande un conseiller',
    (select left(body, 140) from public.chat_messages where conversation_id = p_conv and sender = 'user' order by created_at desc limit 1),
    '/assistance?c=' || p_conv, 'high', 'chat_conversations', p_conv::text, 'chat-esc-' || p_conv);
  return jsonb_build_object('status', 'attente', 'online', v_online);
end $$;

create or replace function public.chat_close(p_conv uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations := private.chat_get(p_conv); v_staff boolean := c.user_id is distinct from auth.uid();
begin
  if c.status = 'clos' then return; end if;
  if v_staff and not private.has_any_perm(array['chat.conseiller', 'chat.admin', 'admin.settings']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  perform private.chat_post(p_conv, 'systeme', case when v_staff then 'Conversation terminée par le conseiller ' || coalesce(private.actor_name(), '') || '.'
    else 'Conversation terminée par ' || c.user_name || '.' end);
  update public.chat_conversations set status = 'clos', closed_at = now(), closed_by = auth.uid(), closed_by_name = private.actor_name() where id = p_conv;
  if v_staff then
    perform private.notify(c.user_id, 'assistance', 'Votre conversation avec l''assistance est terminée', null, null, 'low',
      'chat_conversations', c.id::text, 'chat-close-' || c.id);
  end if;
end $$;

create or replace function public.chat_mark_read(p_conv uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations := private.chat_get(p_conv);
begin
  if c.user_id = auth.uid() then update public.chat_conversations set user_read_at = now() where id = p_conv;
  else update public.chat_conversations set staff_read_at = now() where id = p_conv; end if;
end $$;

-- -----------------------------------------------------------------------------
-- Côté conseiller
-- -----------------------------------------------------------------------------
create or replace function public.chat_set_available(p_on boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_perm('chat.conseiller');
  insert into public.chat_presence(user_id, available, last_seen_at) values (auth.uid(), p_on, now())
  on conflict (user_id) do update set available = excluded.available, last_seen_at = now();
  return jsonb_build_object('available', p_on, 'online', private.chat_online());
end $$;

-- Appelé toutes les minutes par l'Espace chatbot ouvert : garde le conseiller « en ligne ».
create or replace function public.chat_heartbeat()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_perm('chat.conseiller') then return jsonb_build_object('available', false, 'online', private.chat_online()); end if;
  update public.chat_presence set last_seen_at = now() where user_id = auth.uid();
  return jsonb_build_object('available', coalesce((select available from public.chat_presence where user_id = auth.uid()), false), 'online', private.chat_online());
end $$;

create or replace function public.chat_take(p_conv uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  perform private.require_perm('chat.conseiller');
  select * into c from public.chat_conversations where id = p_conv for update;
  if c.id is null or c.status = 'clos' then raise exception 'Conversation introuvable ou terminée' using errcode = 'P0002'; end if;
  if c.assigned_to = auth.uid() then return; end if;
  update public.chat_conversations set status = 'conseiller', assigned_to = auth.uid(), assigned_name = private.actor_name(),
    escalated_at = coalesce(escalated_at, now()) where id = p_conv;
  perform private.chat_post(p_conv, 'systeme', coalesce(private.actor_name(), 'Un conseiller') || ' a rejoint la conversation.');
end $$;

create or replace function public.chat_reply(p_conv uuid, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations; v_body text := trim(coalesce(p_body, ''));
begin
  perform private.require_perm('chat.conseiller');
  if v_body = '' then raise exception 'Message vide' using errcode = '22023'; end if;
  if length(v_body) > 4000 then raise exception 'Message trop long' using errcode = '22023'; end if;
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or c.status = 'clos' then raise exception 'Conversation introuvable ou terminée' using errcode = 'P0002'; end if;
  if c.assigned_to is distinct from auth.uid() then perform public.chat_take(p_conv); end if;
  perform private.chat_post(p_conv, 'conseiller', v_body);
  update public.chat_conversations set staff_read_at = now() where id = p_conv;
  perform private.notify(c.user_id, 'assistance', 'Réponse de l''assistance', left(v_body, 140), '/?chat=1', 'normal',
    'chat_conversations', c.id::text, 'chat-rep-' || c.id || '-' || to_char(now(), 'YYYYMMDDHH24MI'));
end $$;

-- Conversations pour l'Espace chatbot (en cours ou historique).
create or replace function public.chat_inbox(p_closed boolean default false, p_limit int default 100)
returns table(id uuid, user_name text, status text, assigned_name text, created_at timestamptz, last_message_at timestamptz,
  closed_at timestamptz, closed_by_name text, unread boolean, last_body text, messages int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_is_staff() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return query select c.id, c.user_name, c.status, c.assigned_name, c.created_at, c.last_message_at, c.closed_at, c.closed_by_name,
    c.status <> 'clos' and c.status <> 'bot' and exists (select 1 from public.chat_messages m where m.conversation_id = c.id and m.sender = 'user'
      and m.created_at > coalesce(c.staff_read_at, '-infinity')),
    (select left(m.body, 160) from public.chat_messages m where m.conversation_id = c.id order by m.created_at desc limit 1),
    (select count(*)::int from public.chat_messages m where m.conversation_id = c.id)
  from public.chat_conversations c
  where (p_closed and c.status = 'clos') or (not p_closed and c.status <> 'clos')
  order by case c.status when 'attente' then 0 when 'conseiller' then 1 when 'bot' then 2 else 3 end, c.last_message_at desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
end $$;

create or replace function public.chat_advisors()
returns table(name text, available boolean, online boolean, last_seen_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_is_staff() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return query select coalesce(p.rp_name, p.discord_username), coalesce(pr.available, false),
    coalesce(pr.available and pr.last_seen_at > now() - interval '3 minutes', false), pr.last_seen_at
  from private.holders_of('chat.conseiller') h(uid) join public.profiles p on p.id = h.uid
  left join public.chat_presence pr on pr.user_id = h.uid
  order by 3 desc, 1;
end $$;

-- -----------------------------------------------------------------------------
-- Administration
-- -----------------------------------------------------------------------------
create or replace function public.chat_admin_set(p_enabled boolean, p_ai_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.chat_is_admin() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  update public.chat_config set enabled = coalesce(p_enabled, enabled), ai_enabled = coalesce(p_ai_enabled, ai_enabled),
    updated_at = now(), updated_by = auth.uid();
  perform private.audit('chat_admin_set', 'chat_config', 'true', null, jsonb_build_object('enabled', p_enabled, 'ai_enabled', p_ai_enabled), 'admin');
  return public.chat_public_config();
end $$;

create or replace function public.chat_faq_save(p_id uuid, p_question text, p_keywords text, p_answer text, p_link text, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.chat_is_admin() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if coalesce(trim(p_question), '') = '' or coalesce(trim(p_answer), '') = '' then raise exception 'Question et réponse obligatoires' using errcode = '22023'; end if;
  if nullif(trim(p_link), '') is not null and trim(p_link) !~ '^/' then raise exception 'Le lien doit commencer par /' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.chat_faq(question, keywords, answer, link, active, updated_by)
    values (trim(p_question), coalesce(trim(p_keywords), ''), trim(p_answer), nullif(trim(p_link), ''), coalesce(p_active, true), auth.uid()) returning id into v_id;
  else
    update public.chat_faq set question = trim(p_question), keywords = coalesce(trim(p_keywords), ''), answer = trim(p_answer),
      link = nullif(trim(p_link), ''), active = coalesce(p_active, true), updated_at = now(), updated_by = auth.uid()
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Réponse introuvable' using errcode = 'P0002'; end if;
  end if;
  return v_id;
end $$;

create or replace function public.chat_faq_delete(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.chat_is_admin() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  delete from public.chat_faq where id = p_id;
end $$;

-- -----------------------------------------------------------------------------
-- Assistant automatique (Edge Function « chatbot », clé de service uniquement)
-- -----------------------------------------------------------------------------
-- Vérifie que la personne peut recevoir une réponse et renvoie le contexte :
-- configuration, réponses automatiques et derniers messages de SA conversation.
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
    'messages', (select jsonb_agg(jsonb_build_object('sender', x.sender, 'body', x.body) order by x.created_at)
      from (select * from public.chat_messages where conversation_id = p_conv and sender in ('user', 'bot') order by created_at desc limit 12) x));
end $$;

create or replace function public.chat_bot_post(p_conv uuid, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or c.status <> 'bot' then return null; end if;
  return private.chat_post(p_conv, 'bot', left(trim(p_body), 3500), true);
end $$;

revoke all on function public.chat_send(text), public.chat_feedback(uuid, boolean), public.chat_escalate(uuid), public.chat_close(uuid),
  public.chat_mark_read(uuid), public.chat_set_available(boolean), public.chat_heartbeat(), public.chat_take(uuid), public.chat_reply(uuid, text),
  public.chat_inbox(boolean, int), public.chat_advisors(), public.chat_admin_set(boolean, boolean),
  public.chat_faq_save(uuid, text, text, text, text, boolean), public.chat_faq_delete(uuid),
  public.chat_bot_context(uuid, uuid), public.chat_bot_post(uuid, text) from public, anon;
grant execute on function public.chat_send(text), public.chat_feedback(uuid, boolean), public.chat_escalate(uuid), public.chat_close(uuid),
  public.chat_mark_read(uuid), public.chat_set_available(boolean), public.chat_heartbeat(), public.chat_take(uuid), public.chat_reply(uuid, text),
  public.chat_inbox(boolean, int), public.chat_advisors(), public.chat_admin_set(boolean, boolean),
  public.chat_faq_save(uuid, text, text, text, text, boolean), public.chat_faq_delete(uuid) to authenticated;
revoke all on function public.chat_bot_context(uuid, uuid), public.chat_bot_post(uuid, text) from authenticated;
grant execute on function public.chat_bot_context(uuid, uuid), public.chat_bot_post(uuid, text) to service_role;

-- Réponses automatiques de départ (modifiables dans l'Espace chatbot).
insert into public.chat_faq(question, keywords, answer, link)
select * from (values
  ('Comment consulter mes bulletins de paie ?', 'paie salaire bulletin fiche de paie', 'Vos bulletins sont dans « Mes bulletins de paie » (menu Général). Chaque bulletin validé peut être ouvert en PDF.', '/mes-bulletins'),
  ('Où signer mon contrat ?', 'contrat signer signature avenant', 'Ouvrez « Mes contrats » : les documents en attente de votre signature y apparaissent avec le bouton « Signer ».', '/mes-contrats'),
  ('Comment indiquer mes disponibilités ?', 'disponibilité dispo absence créneau planning', 'Rendez-vous dans « Mes disponibilités » (menu Préfecture) pour ajouter vos créneaux et absences.', '/disponibilites'),
  ('Comment recevoir les notifications sur mon téléphone ?', 'notification téléphone push alerte', 'Dans « Notifications » puis « Réglages », activez les notifications sur cet appareil et choisissez les catégories.', '/notifications/reglages'),
  ('Comment prendre rendez-vous avec la Préfecture ?', 'rendez-vous rdv citoyen demande', 'Les citoyens prennent rendez-vous depuis l''espace citoyen, rubrique « Rendez-vous ».', '/citoyens/rendez-vous'),
  ('Comment déclarer le chiffre d''affaires de mon entreprise ?', 'déclaration impôt chiffre affaires entreprise fiscalité', 'Ouvrez votre espace entreprise : l''onglet « Déclarations » permet de déclarer chaque semaine. Le bulletin d''imposition est envoyé automatiquement.', null)
) v(q, k, a, l)
where not exists (select 1 from public.chat_faq);
