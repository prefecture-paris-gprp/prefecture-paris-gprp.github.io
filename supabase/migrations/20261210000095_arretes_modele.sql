-- =============================================================================
-- 0095 — Arrêtés au modèle officiel de la Préfecture.
--  * Numérotation « AAAA-NNNNN » (ex. 2026-00006), attribuée à la publication ;
--    un numéro peut être fixé à la main (suite d'une numérotation existante).
--  * Données du modèle (citizen_posts.model) : visas et considérants, qualité du
--    signataire, date de signature. Le texte (body) porte le dispositif :
--    TITRE…, ARTICLE…, paragraphes et listes. Le PDF est composé dans le
--    navigateur à partir de ces données (même rendu partout, sans stockage).
-- =============================================================================

alter table public.citizen_posts add column model jsonb check (model is null or jsonb_typeof(model) = 'object');

-- Modèle nettoyé et vérifié (null si absent).
create or replace function private.citizen_model(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return null; end if;
  v := jsonb_strip_nulls(jsonb_build_object(
    'visas', nullif(trim(p ->> 'visas'), ''),
    'qualite', nullif(trim(p ->> 'qualite'), ''),
    'faitLe', nullif(p ->> 'faitLe', ''),
    'numero', nullif(trim(p ->> 'numero'), '')));
  if length(coalesce(v ->> 'visas', '')) > 20000 then raise exception 'Visas : 20 000 caractères au plus' using errcode = '22023'; end if;
  if length(coalesce(v ->> 'qualite', '')) > 600 then
    raise exception 'Bloc de signature trop long' using errcode = '22023';
  end if;
  if v ? 'faitLe' and (v ->> 'faitLe') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Date de signature invalide' using errcode = '22023'; end if;
  if v ? 'faitLe' then perform (v ->> 'faitLe')::date; end if;
  if v ? 'numero' and (v ->> 'numero') !~ '^\d{4}-\d{5}$' then
    raise exception 'Numéro d''arrêté au format AAAA-NNNNN (ex. 2026-00007)' using errcode = '22023';
  end if;
  return v;
end $$;

-- Numéro à attribuer à la publication : numéro choisi (s'il est libre), sinon le suivant de l'année.
create or replace function private.citizen_arrete_ref(p_id uuid, p_model jsonb)
returns text language plpgsql set search_path = '' as $$
declare v_year text := to_char(now() at time zone 'Europe/Paris', 'YYYY'); v_n int; v_ref text := p_model ->> 'numero';
begin
  perform pg_advisory_xact_lock(hashtext('citizen_arrete_ref'));
  if v_ref is not null then
    if exists (select 1 from public.citizen_posts where ref = v_ref and id <> p_id) then
      raise exception 'Le numéro d''arrêté % est déjà utilisé', v_ref using errcode = '23505';
    end if;
    return v_ref;
  end if;
  select coalesce(max(substr(ref, 6)::int), 0) + 1 into v_n from public.citizen_posts where ref ~ ('^' || v_year || '-\d{5}$');
  return v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

create or replace function public.citizen_post_save(p_id uuid, p_data jsonb, p_publish boolean default false)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  old public.citizen_posts; v public.citizen_posts; f jsonb; v_kind text := coalesce(p_data ->> 'kind', 'information');
  v_files jsonb := coalesce(p_data -> 'files', '[]'); v_model jsonb;
begin
  perform private.require_perm('citizens.publish');
  if v_kind not in ('information', 'arrete') then raise exception 'Type invalide' using errcode = '22023'; end if;
  if coalesce(length(trim(p_data ->> 'title')), 0) < 2 then raise exception 'Titre obligatoire' using errcode = '22023'; end if;
  if jsonb_typeof(v_files) <> 'array' or jsonb_array_length(v_files) > 20 then raise exception '20 fichiers au plus' using errcode = '22023'; end if;
  for f in select * from jsonb_array_elements(v_files) loop
    if not exists (select 1 from storage.objects where bucket_id = 'citizen' and name = f ->> 'path') then
      raise exception 'Fichier introuvable : %', f ->> 'name' using errcode = 'P0002';
    end if;
  end loop;
  if v_kind = 'arrete' and coalesce(trim(p_data ->> 'body'), '') = '' and jsonb_array_length(v_files) = 0 then
    raise exception 'Le texte de l''arrêté (ou un fichier) est obligatoire' using errcode = '22023';
  end if;
  v_model := case when v_kind = 'arrete' then private.citizen_model(p_data -> 'model') end;
  if p_id is not null then
    select * into old from public.citizen_posts where id = p_id for update;
    if old.id is null then raise exception 'Publication introuvable' using errcode = 'P0002'; end if;
    if old.kind <> v_kind then raise exception 'Le type d''une publication ne peut pas changer' using errcode = '22023'; end if;
    if old.status = 'abroge' then raise exception 'Un arrêté abrogé ne peut plus être modifié' using errcode = '22023'; end if;
    -- Le numéro d'un arrêté déjà numéroté ne change plus.
    if old.ref is not null and v_model is not null then v_model := v_model - 'numero'; end if;
  end if;
  if v_model ? 'numero' and exists (select 1 from public.citizen_posts where ref = v_model ->> 'numero' and id is distinct from p_id) then
    raise exception 'Le numéro d''arrêté % est déjà utilisé', v_model ->> 'numero' using errcode = '23505';
  end if;

  if p_id is null then
    insert into public.citizen_posts(kind, title, summary, body, category, files, pinned, effective_from, effective_until, signed_by, model, created_by, updated_by)
    values (v_kind, trim(p_data ->> 'title'), nullif(trim(p_data ->> 'summary'), ''), coalesce(p_data ->> 'body', ''), nullif(trim(p_data ->> 'category'), ''),
      v_files, coalesce((p_data ->> 'pinned')::boolean, false), nullif(p_data ->> 'effective_from', '')::date, nullif(p_data ->> 'effective_until', '')::date,
      nullif(trim(p_data ->> 'signed_by'), ''), v_model, auth.uid(), auth.uid())
    returning * into v;
  else
    update public.citizen_posts set title = trim(p_data ->> 'title'), summary = nullif(trim(p_data ->> 'summary'), ''), body = coalesce(p_data ->> 'body', ''),
      category = nullif(trim(p_data ->> 'category'), ''), files = v_files, pinned = coalesce((p_data ->> 'pinned')::boolean, false),
      effective_from = nullif(p_data ->> 'effective_from', '')::date, effective_until = nullif(p_data ->> 'effective_until', '')::date,
      signed_by = nullif(trim(p_data ->> 'signed_by'), ''), model = v_model, updated_by = auth.uid(), updated_at = now()
    where id = p_id returning * into v;
  end if;

  if p_publish and v.status in ('brouillon', 'archive') then
    if v.kind = 'arrete' and v.ref is null then v.ref := private.citizen_arrete_ref(v.id, v.model); end if;
    update public.citizen_posts set status = 'publie', ref = v.ref, published_at = coalesce(published_at, now()), ended_at = null, end_reason = null
    where id = v.id returning * into v;
  end if;

  perform private.audit(case when p_id is null then 'citizen_post_create' else 'citizen_post_update' end, 'citizen_posts', v.id::text,
    case when p_id is not null then to_jsonb(old) - 'body' end, to_jsonb(v) - 'body', 'citoyens');
  return v.id;
end $$;

create or replace function public.citizen_post_action(p_id uuid, p_action text, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare old public.citizen_posts; v_ref text;
begin
  perform private.require_perm('citizens.publish');
  select * into old from public.citizen_posts where id = p_id for update;
  if old.id is null then raise exception 'Publication introuvable' using errcode = 'P0002'; end if;
  if old.status = 'abroge' then raise exception 'Un arrêté abrogé est définitif' using errcode = '22023'; end if;
  case p_action
    when 'publier' then
      v_ref := old.ref;
      if old.kind = 'arrete' and v_ref is null then v_ref := private.citizen_arrete_ref(old.id, old.model); end if;
      update public.citizen_posts set status = 'publie', ref = v_ref, published_at = coalesce(published_at, now()), ended_at = null, end_reason = null,
        updated_by = auth.uid(), updated_at = now() where id = p_id;
    when 'depublier' then
      if old.kind = 'arrete' and old.ref is not null then
        raise exception 'Un arrêté publié ne se retire pas : abrogez-le' using errcode = '22023';
      end if;
      update public.citizen_posts set status = 'brouillon', updated_by = auth.uid(), updated_at = now() where id = p_id;
    when 'archiver' then
      if old.kind <> 'information' then raise exception 'Seules les informations s''archivent' using errcode = '22023'; end if;
      update public.citizen_posts set status = 'archive', ended_at = now(), end_reason = nullif(trim(p_reason), ''), updated_by = auth.uid(), updated_at = now() where id = p_id;
    when 'abroger' then
      if old.kind <> 'arrete' or old.status <> 'publie' then raise exception 'Seul un arrêté publié peut être abrogé' using errcode = '22023'; end if;
      if coalesce(trim(p_reason), '') = '' then raise exception 'Motif de l''abrogation obligatoire' using errcode = '22023'; end if;
      update public.citizen_posts set status = 'abroge', ended_at = now(), end_reason = trim(p_reason), updated_by = auth.uid(), updated_at = now() where id = p_id;
    when 'supprimer' then
      if old.status <> 'brouillon' or old.ref is not null then raise exception 'Seul un brouillon jamais publié peut être supprimé' using errcode = '22023'; end if;
      delete from public.citizen_posts where id = p_id;
    else raise exception 'Action inconnue' using errcode = '22023';
  end case;
  perform private.audit('citizen_post_' || p_action, 'citizen_posts', p_id::text, to_jsonb(old) - 'body', null, 'citoyens', p_reason);
end $$;

-- Lecture publique : le modèle est renvoyé (sans le numéro souhaité, interne).
drop function public.citizen_posts_public(text);
create function public.citizen_posts_public(p_kind text)
returns table (id uuid, kind text, ref text, title text, summary text, body text, category text, files jsonb, pinned boolean,
  effective_from date, effective_until date, signed_by text, published_at timestamptz, ended_at timestamptz, end_reason text, state text, model jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.kind, p.ref, p.title, p.summary, p.body, p.category, p.files, p.pinned, p.effective_from, p.effective_until,
    p.signed_by, p.published_at, p.ended_at, p.end_reason, private.citizen_arrete_state(p), p.model - 'numero'
  from public.citizen_posts p
  where p.kind = p_kind and (p.status = 'publie' or (p.kind = 'arrete' and p.status = 'abroge'))
  order by p.pinned desc, p.published_at desc
  limit 500
$$;
revoke all on function public.citizen_posts_public(text) from public;
grant execute on function public.citizen_posts_public(text) to anon, authenticated;
revoke all on function private.citizen_model(jsonb), private.citizen_arrete_ref(uuid, jsonb) from public;
