-- =============================================================================
-- 0105 — Numéros d'identification et pièces jointes dans les messages.
--  * Entreprises : SIREN (9 chiffres) et SIRET du siège (SIREN + NIC à
--    5 chiffres), générés par le site, clé de Luhn valide comme les vrais.
--    Les entreprises existantes reçoivent les leurs.
--  * Associations : numéro RNA (W + 9 chiffres, préfixe 75 : Paris), SIREN
--    et SIRET, générés de la même façon.
--  * Numéros uniques et définitifs (non modifiables).
--  * Pièces jointes (10 fichiers, 10 Mo chacun) sur les messages de Contact,
--    des demandes budgétaires, de la gestion de crise et du chat (usager et
--    conseiller). Fichiers privés : visibles seulement de qui voit le message.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Numéros
-- -----------------------------------------------------------------------------
-- Chiffre complétant une suite pour que l'ensemble vérifie la clé de Luhn.
create or replace function private.luhn_digit(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare s int := 0; d int; i int; n int := length(p);
begin
  -- Le chiffre ajouté sera en position paire depuis la droite : on double
  -- les chiffres en position impaire (depuis la droite) de p.
  for i in 0 .. n - 1 loop
    d := substr(p, n - i, 1)::int;
    if i % 2 = 0 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d;
  end loop;
  return ((10 - s % 10) % 10)::text;
end $$;

create or replace function private.luhn_ok(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare s int := 0; d int; i int; n int := length(p);
begin
  if p !~ '^[0-9]+$' then return false; end if;
  for i in 0 .. n - 1 loop
    d := substr(p, n - i, 1)::int;
    if i % 2 = 1 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    s := s + d;
  end loop;
  return s % 10 = 0;
end $$;

-- SIREN libre (entreprises et associations partagent le répertoire SIRENE).
create or replace function private.new_siren() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text;
begin
  loop
    v := (1 + floor(random() * 9))::int::text || lpad(floor(random() * 10000000)::int::text, 7, '0');
    v := v || private.luhn_digit(v);
    exit when not exists (select 1 from public.companies where siren = v)
          and not exists (select 1 from public.associations where siren = v);
  end loop;
  return v;
end $$;

-- SIRET du siège : SIREN + NIC « 0001x » (x : clé de Luhn sur 14 chiffres).
create or replace function private.siret_of(p_siren text) returns text
language sql immutable set search_path = '' as $$
  select p_siren || '0001' || private.luhn_digit(p_siren || '0001')
$$;

create or replace function private.new_rna() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v text;
begin
  loop
    v := 'W75' || lpad(floor(random() * 10000000)::int::text, 7, '0');
    exit when not exists (select 1 from public.associations where rna = v);
  end loop;
  return v;
end $$;

alter table public.companies add column siren text, add column siret text;
alter table public.associations add column rna text, add column siren text, add column siret text;

create or replace function private.ident_fill() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.siren := private.new_siren();
    new.siret := private.siret_of(new.siren);
    if tg_table_name = 'associations' then new := jsonb_populate_record(new, jsonb_build_object('rna', private.new_rna())); end if;
  else
    -- Numéros définitifs : une fois attribués, ils ne changent plus.
    if old.siren is not null and (new.siren is distinct from old.siren or new.siret is distinct from old.siret) then
      raise exception 'Le SIREN et le SIRET ne se modifient pas' using errcode = '42501';
    end if;
    if tg_table_name = 'associations' then
      if to_jsonb(old) ->> 'rna' is not null and to_jsonb(new) ->> 'rna' is distinct from to_jsonb(old) ->> 'rna' then
        raise exception 'Le numéro RNA ne se modifie pas' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;
create trigger companies_ident before insert or update on public.companies for each row execute function private.ident_fill();
create trigger associations_ident before insert or update on public.associations for each row execute function private.ident_fill();

-- Attribution aux entreprises et associations existantes.
do $$
declare r record; v text;
begin
  for r in select id from public.companies where siren is null order by created_at loop
    v := private.new_siren();
    update public.companies set siren = v, siret = private.siret_of(v) where id = r.id;
  end loop;
  for r in select id from public.associations where siren is null order by created_at loop
    v := private.new_siren();
    update public.associations set siren = v, siret = private.siret_of(v), rna = private.new_rna() where id = r.id;
  end loop;
end $$;

alter table public.companies alter column siren set not null, alter column siret set not null,
  add constraint companies_siren_format check (siren ~ '^[0-9]{9}$'), add constraint companies_siret_format check (siret ~ '^[0-9]{14}$' and left(siret, 9) = siren);
alter table public.associations alter column siren set not null, alter column siret set not null, alter column rna set not null,
  add constraint associations_siren_format check (siren ~ '^[0-9]{9}$'), add constraint associations_siret_format check (siret ~ '^[0-9]{14}$' and left(siret, 9) = siren),
  add constraint associations_rna_format check (rna ~ '^W[0-9]{9}$');
create unique index companies_siren_key on public.companies (siren);
create unique index associations_siren_key on public.associations (siren);
create unique index associations_rna_key on public.associations (rna);

-- -----------------------------------------------------------------------------
-- 2. Pièces jointes des messages
-- -----------------------------------------------------------------------------
insert into storage.buckets(id, name, public, file_size_limit) values ('pieces-jointes', 'pieces-jointes', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

alter table public.contact_messages add column attachments jsonb not null default '[]';
alter table public.budget_request_messages add column attachments jsonb not null default '[]';
alter table public.crise_messages add column attachments jsonb not null default '[]';
alter table public.chat_messages add column attachments jsonb not null default '[]';
create index contact_messages_att on public.contact_messages using gin (attachments jsonb_path_ops) where attachments <> '[]';
create index budget_request_messages_att on public.budget_request_messages using gin (attachments jsonb_path_ops) where attachments <> '[]';
create index crise_messages_att on public.crise_messages using gin (attachments jsonb_path_ops) where attachments <> '[]';
create index chat_messages_att on public.chat_messages using gin (attachments jsonb_path_ops) where attachments <> '[]';

-- Dépôt : dans son propre dossier (<id du compte>/<uuid>/<nom>).
create policy pieces_jointes_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pieces-jointes' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]{1,160}$' and split_part(name, '/', 1) = auth.uid()::text);

-- Lecture : l'auteur du dépôt, ou toute personne qui voit (RLS) un message
-- citant le fichier. Fonction exécutée avec les droits de l'appelant.
create or replace function private.attachment_visible(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select split_part(p_name, '/', 1) = auth.uid()::text
    or exists (select 1 from public.contact_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.budget_request_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.crise_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
    or exists (select 1 from public.chat_messages where attachments @> jsonb_build_array(jsonb_build_object('path', p_name)))
$$;
grant execute on function private.attachment_visible(text) to authenticated;
create policy pieces_jointes_read on storage.objects for select to authenticated
  using (bucket_id = 'pieces-jointes' and private.attachment_visible(name));

-- Contrôle : 10 fichiers au plus, déposés par l'auteur, réellement présents.
create or replace function private.check_attachments(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f jsonb; v_out jsonb := '[]';
begin
  if p is null or p = 'null'::jsonb or p = '[]'::jsonb then return '[]'; end if;
  if jsonb_typeof(p) <> 'array' then raise exception 'Pièces jointes invalides' using errcode = '22023'; end if;
  if jsonb_array_length(p) > 10 then raise exception 'Dix pièces jointes au plus' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(p) loop
    if coalesce(f ->> 'path', '') !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[^/]{1,160}$' or split_part(f ->> 'path', '/', 1) <> auth.uid()::text
       or not exists (select 1 from storage.objects where bucket_id = 'pieces-jointes' and name = f ->> 'path') then
      raise exception 'Pièce jointe introuvable : %', coalesce(f ->> 'name', '?') using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('path', f ->> 'path', 'name', left(coalesce(nullif(trim(f ->> 'name'), ''), 'fichier'), 160),
      'size', case when (f ->> 'size') ~ '^[0-9]{1,12}$' then (f ->> 'size')::bigint end, 'type', left(coalesce(f ->> 'type', ''), 120)));
  end loop;
  return v_out;
end $$;

-- Fonctions d'envoi : l'ancienne version passe dans « private » et la
-- fonction publique (même nom, même usage) accepte en plus p_attachments.
alter function public.contact_send(text, uuid, uuid, text, text) set schema private;
alter function private.contact_send(text, uuid, uuid, text, text) rename to contact_send_base;
create function public.contact_send(p_kind text, p_org uuid, p_service uuid, p_subject text, p_body text, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_id uuid;
begin
  v_id := private.contact_send_base(p_kind, p_org, p_service, p_subject, p_body);
  if v_files <> '[]' then
    update public.contact_messages set attachments = v_files
     where id = (select id from public.contact_messages where thread_id = v_id and author_id = auth.uid() order by created_at desc limit 1);
  end if;
  return v_id;
end $$;

alter function public.contact_reply(uuid, text) set schema private;
alter function private.contact_reply(uuid, text) rename to contact_reply_base;
create function public.contact_reply(p_thread uuid, p_body text, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_id uuid;
begin
  v_id := private.contact_reply_base(p_thread, p_body);
  if v_files <> '[]' then update public.contact_messages set attachments = v_files where id = v_id; end if;
  return v_id;
end $$;

alter function public.budget_request_ask(uuid, text) set schema private;
alter function private.budget_request_ask(uuid, text) rename to budget_request_ask_base;
create function public.budget_request_ask(p_request uuid, p_message text, p_attachments jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments);
begin
  perform private.budget_request_ask_base(p_request, p_message);
  if v_files <> '[]' then
    update public.budget_request_messages set attachments = v_files
     where id = (select id from public.budget_request_messages where request_id = p_request and author_id = auth.uid() and created_at = now()
                  order by created_at desc limit 1);
  end if;
end $$;

alter function public.budget_request_reply(uuid, text, jsonb) set schema private;
alter function private.budget_request_reply(uuid, text, jsonb) rename to budget_request_reply_base;
create function public.budget_request_reply(p_request uuid, p_message text, p_lines jsonb default null, p_attachments jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_n int;
begin
  perform private.budget_request_reply_base(p_request, p_message, p_lines);
  if v_files <> '[]' then
    update public.budget_request_messages set attachments = v_files
     where id = (select id from public.budget_request_messages where request_id = p_request and author_id = auth.uid() and created_at = now()
                  order by created_at desc limit 1);
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'Ajoutez un message avec les pièces jointes' using errcode = '22023'; end if;
  end if;
end $$;

alter function public.crise_message_send(uuid, text, uuid, uuid, text, text, text, boolean) set schema private;
alter function private.crise_message_send(uuid, text, uuid, uuid, text, text, text, boolean) rename to crise_message_send_base;
create function public.crise_message_send(p_dispositif uuid, p_kind text, p_account uuid, p_parent uuid, p_category text, p_subject text,
  p_body text, p_important boolean default false, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_id uuid;
begin
  v_id := private.crise_message_send_base(p_dispositif, p_kind, p_account, p_parent, p_category, p_subject, p_body, p_important);
  if v_files <> '[]' then update public.crise_messages set attachments = v_files where id = v_id; end if;
  return v_id;
end $$;

alter function public.chat_send(text) set schema private;
alter function private.chat_send(text) rename to chat_send_base;
create function public.chat_send(p_body text, p_attachments jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_res jsonb;
begin
  v_res := private.chat_send_base(p_body);
  if v_files <> '[]' then
    update public.chat_messages set attachments = v_files
     where id = (select id from public.chat_messages where conversation_id = (v_res ->> 'conversation')::uuid and sender = 'user'
                   and author_id = auth.uid() order by created_at desc limit 1);
  end if;
  return v_res;
end $$;

alter function public.chat_reply(uuid, text) set schema private;
alter function private.chat_reply(uuid, text) rename to chat_reply_base;
create function public.chat_reply(p_conv uuid, p_body text, p_attachments jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments);
begin
  perform private.chat_reply_base(p_conv, p_body);
  if v_files <> '[]' then
    update public.chat_messages set attachments = v_files
     where id = (select id from public.chat_messages where conversation_id = p_conv and author_id = auth.uid() and sender <> 'user'
                  order by created_at desc limit 1);
  end if;
end $$;

-- Droits : les versions de base ne sont plus appelables directement.
revoke all on function private.contact_send_base(text, uuid, uuid, text, text), private.contact_reply_base(uuid, text),
  private.budget_request_ask_base(uuid, text), private.budget_request_reply_base(uuid, text, jsonb),
  private.crise_message_send_base(uuid, text, uuid, uuid, text, text, text, boolean), private.chat_send_base(text), private.chat_reply_base(uuid, text),
  private.check_attachments(jsonb), private.new_siren(), private.new_rna(), private.ident_fill() from public, anon, authenticated;
revoke all on function public.contact_send(text, uuid, uuid, text, text, jsonb), public.contact_reply(uuid, text, jsonb),
  public.budget_request_ask(uuid, text, jsonb), public.budget_request_reply(uuid, text, jsonb, jsonb),
  public.crise_message_send(uuid, text, uuid, uuid, text, text, text, boolean, jsonb), public.chat_send(text, jsonb), public.chat_reply(uuid, text, jsonb) from public, anon;
grant execute on function public.contact_send(text, uuid, uuid, text, text, jsonb), public.contact_reply(uuid, text, jsonb),
  public.budget_request_ask(uuid, text, jsonb), public.budget_request_reply(uuid, text, jsonb, jsonb),
  public.crise_message_send(uuid, text, uuid, uuid, text, text, text, boolean, jsonb), public.chat_send(text, jsonb), public.chat_reply(uuid, text, jsonb) to authenticated;
