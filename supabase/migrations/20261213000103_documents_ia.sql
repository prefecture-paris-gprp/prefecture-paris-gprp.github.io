-- =============================================================================
-- 0103 — Générateur de documents : rédaction de tout type de document par l'IA.
--  * Les documents utilisent le papier officiel des arrêtés (cadre, logos) avec
--    un gabarit adapté au type (intitulé, mentions, préambule, formule, corps,
--    signature) ; le contenu est éditable puis enregistré dans ai_documents.
--  * document_ai_begin() est appelée par l'Edge Function document-ai avec le
--    jeton de la personne : droit docgen.use / docgen.manage, 30 rédactions par
--    heure et par personne, contexte RP commun aux arrêtés, rédacteur et dernier
--    arrêté publié (exemple de style).
--  * Visibilité : l'auteur (docgen.use) et les gestionnaires (docgen.manage),
--    comme les documents générés depuis un modèle. Aucune suppression physique.
-- =============================================================================

create table public.document_ai_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index document_ai_log_user_idx on public.document_ai_log(user_id, at desc);
alter table public.document_ai_log enable row level security;
revoke all on public.document_ai_log from anon, authenticated;

create table public.ai_documents (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  doc_type text not null check (length(doc_type) between 1 and 80),
  title text not null check (length(title) between 1 and 160),
  content jsonb not null check (jsonb_typeof(content) = 'object' and length(content::text) <= 200000),
  created_by uuid not null references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_name text,
  deleted_at timestamptz,
  deleted_by_name text,
  deleted_reason text
);
create index ai_documents_created_idx on public.ai_documents(created_by, created_at desc);
create trigger ai_documents_nodelete before delete on public.ai_documents for each row execute function private.forbid_delete();
alter table public.ai_documents enable row level security;
revoke all on public.ai_documents from anon, authenticated;
grant select on public.ai_documents to authenticated;
create policy aid_read on public.ai_documents for select to authenticated
  using (deleted_at is null and ((created_by = auth.uid() and private.has_perm('docgen.use')) or private.has_perm('docgen.manage')));

create or replace function public.document_ai_begin()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_used int;
begin
  if not private.has_any_perm(array['docgen.use', 'docgen.manage']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('document_ai_' || auth.uid()::text));
  select count(*) into v_used from public.document_ai_log where user_id = auth.uid() and at > now() - interval '1 hour';
  if v_used >= 30 then raise exception 'Limite atteinte : 30 rédactions par heure. Réessayez plus tard.' using errcode = '54000'; end if;
  insert into public.document_ai_log(user_id) values (auth.uid());
  delete from public.document_ai_log where at < now() - interval '30 days';
  return jsonb_build_object(
    'context', coalesce((select context from public.arrete_ai_config), ''),
    'today', to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    'auteur', jsonb_build_object('nom', private.actor_name(),
      'fonction', (select coalesce(nullif(trim(a.position), ''), g.name) from public.agents a left join public.grades g on g.id = a.grade_id
        where a.profile_id = auth.uid() and a.removed_at is null order by a.created_at desc limit 1)),
    'exemple', (select jsonb_build_object('numero', p.ref, 'portant', p.title, 'visas', left(coalesce(p.model ->> 'visas', ''), 2000), 'dispositif', left(p.body, 3000))
      from public.citizen_posts p where p.kind = 'arrete' and p.status in ('publie', 'abroge') and p.model is not null
      order by p.published_at desc limit 1));
end $$;

-- Création (p_id null) ou mise à jour d'un document rédigé.
create or replace function public.ai_document_save(p_id uuid, p_type text, p_title text, p_content jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.ai_documents; v_id uuid;
begin
  if not private.has_any_perm(array['docgen.use', 'docgen.manage']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if coalesce(trim(p_title), '') = '' or length(trim(p_title)) > 160 then raise exception 'Titre obligatoire (160 caractères au plus)' using errcode = '22023'; end if;
  if coalesce(trim(p_type), '') = '' or length(trim(p_type)) > 80 then raise exception 'Type de document obligatoire' using errcode = '22023'; end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' or length(p_content::text) > 200000 then raise exception 'Contenu invalide' using errcode = '22023'; end if;
  if coalesce(trim(p_content ->> 'corps'), '') = '' then raise exception 'Le document est vide' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.ai_documents(ref, doc_type, title, content, created_by, created_by_name)
    values (private.new_ref('DR'), trim(p_type), trim(p_title), p_content, auth.uid(), private.actor_name())
    returning id into v_id;
    perform private.audit('ai_document_create', 'ai_documents', v_id::text, null, jsonb_build_object('type', trim(p_type), 'title', trim(p_title)), 'documents');
    return v_id;
  end if;
  select * into d from public.ai_documents where id = p_id and deleted_at is null for update;
  if d.id is null then raise exception 'Document introuvable' using errcode = 'P0002'; end if;
  if not ((d.created_by = auth.uid() and private.has_perm('docgen.use')) or private.has_perm('docgen.manage')) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  update public.ai_documents set doc_type = trim(p_type), title = trim(p_title), content = p_content,
    updated_at = now(), updated_by_name = private.actor_name() where id = p_id;
  perform private.audit('ai_document_update', 'ai_documents', p_id::text, jsonb_build_object('title', d.title, 'content', d.content),
    jsonb_build_object('title', trim(p_title)), 'documents');
  return p_id;
end $$;

create or replace function public.ai_document_delete(p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.ai_documents;
begin
  select * into d from public.ai_documents where id = p_id and deleted_at is null for update;
  if d.id is null then raise exception 'Document introuvable' using errcode = 'P0002'; end if;
  if not ((d.created_by = auth.uid() and private.has_perm('docgen.use')) or private.has_perm('docgen.manage')) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  update public.ai_documents set deleted_at = now(), deleted_by_name = private.actor_name(), deleted_reason = nullif(trim(coalesce(p_reason, '')), '') where id = p_id;
  perform private.audit('ai_document_delete', 'ai_documents', p_id::text, null, null, 'documents', p_reason);
end $$;

revoke all on function public.document_ai_begin(), public.ai_document_save(uuid, text, text, jsonb), public.ai_document_delete(uuid, text) from public, anon;
grant execute on function public.document_ai_begin(), public.ai_document_save(uuid, text, text, jsonb), public.ai_document_delete(uuid, text) to authenticated;

notify pgrst, 'reload schema';
