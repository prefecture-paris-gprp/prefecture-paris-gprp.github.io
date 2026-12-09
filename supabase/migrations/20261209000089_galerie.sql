-- =============================================================================
-- 0089 — Galerie d'images.
-- Images déposées depuis l'administration, chacune avec son public :
--   tous                 : tout compte connecté (Préfecture, entreprises, services publics)
--   prefecture           : agents de la Préfecture
--   services_prefecture  : agents de certains services de la Préfecture (service_ids)
--   entreprises          : dirigeants et déclarants d'entreprise
--   services_publics     : membres des services publics (tous, ou certains comptes : account_ids)
-- Le contrôle est fait côté serveur : RLS sur la table et sur le stockage (bucket privé).
-- =============================================================================
insert into public.permissions(code, category, label, description, sensitive) values
  ('gallery.manage', 'Administration', 'Gérer la galerie d''images',
   'Ajouter, modifier, ordonner et retirer les images de la galerie, et choisir à qui elles s''affichent.', false)
on conflict (code) do nothing;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('gallery', 'gallery', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create table public.gallery_images (
  id uuid primary key default gen_random_uuid(),
  path text not null unique check (path ~ '^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif)$'),
  caption text check (caption is null or length(caption) <= 200),
  audience text not null default 'tous' check (audience in ('tous', 'prefecture', 'services_prefecture', 'entreprises', 'services_publics')),
  service_ids uuid[] not null default '{}',
  account_ids uuid[] not null default '{}',
  active boolean not null default true,
  sort_order int not null default 0,
  created_by uuid references public.profiles(id),
  author_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index gallery_images_sort_idx on public.gallery_images(sort_order, created_at desc);
alter table public.gallery_images enable row level security;
revoke all on public.gallery_images from anon, authenticated;
grant select on public.gallery_images to authenticated;

create or replace function private.gallery_manager() returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_any_perm(array['gallery.manage', 'admin.settings'])
$$;

create or replace function private.gallery_visible(g public.gallery_images) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.gallery_manager() or (g.active and case g.audience
    when 'tous' then private.is_prefecture_staff(auth.uid()) or private.is_company_user() or private.is_service_member()
    when 'prefecture' then private.is_prefecture_staff(auth.uid())
    when 'services_prefecture' then private.is_prefecture_staff(auth.uid())
      and exists (select 1 from public.profiles p where p.id = auth.uid() and p.service_id = any(g.service_ids))
    when 'entreprises' then private.is_company_user()
    when 'services_publics' then private.is_service_member() and (cardinality(g.account_ids) = 0
      or exists (select 1 from public.budget_account_members m join public.profiles p on p.discord_id = m.discord_id
                 where p.id = auth.uid() and m.revoked_at is null and m.account_id = any(g.account_ids)))
    else false end)
$$;

create policy gallery_read on public.gallery_images for select to authenticated using (private.gallery_visible(gallery_images));

-- Stockage : lecture seulement des fichiers d'images visibles ; dépôt et retrait par les gestionnaires.
create policy gallery_files_read on storage.objects for select to authenticated
  using (bucket_id = 'gallery' and (private.gallery_manager()
    or exists (select 1 from public.gallery_images g where g.path = name and private.gallery_visible(g))));
create policy gallery_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'gallery' and private.gallery_manager() and name ~ '^[0-9a-f-]{36}\.(jpg|jpeg|png|webp|gif)$');
create policy gallery_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'gallery' and private.gallery_manager());

-- -----------------------------------------------------------------------------
-- Écriture (gestionnaires uniquement)
-- -----------------------------------------------------------------------------
create or replace function private.gallery_check(p_audience text, p_service_ids uuid[], p_account_ids uuid[]) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_audience not in ('tous', 'prefecture', 'services_prefecture', 'entreprises', 'services_publics') then
    raise exception 'Public inconnu' using errcode = '22023';
  end if;
  if p_audience = 'services_prefecture' and cardinality(coalesce(p_service_ids, '{}')) = 0 then
    raise exception 'Choisissez au moins un service' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_service_ids, '{}')) s where not exists (select 1 from public.services x where x.id = s)) then
    raise exception 'Service inconnu' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_account_ids, '{}')) s where not exists (select 1 from public.budget_accounts x where x.id = s and x.kind = 'service')) then
    raise exception 'Service public inconnu' using errcode = '22023';
  end if;
end $$;

create or replace function public.gallery_image_add(p_path text, p_caption text, p_audience text, p_service_ids uuid[], p_account_ids uuid[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not private.gallery_manager() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  perform private.gallery_check(p_audience, p_service_ids, p_account_ids);
  if not exists (select 1 from storage.objects where bucket_id = 'gallery' and name = p_path) then
    raise exception 'Fichier introuvable' using errcode = 'P0002';
  end if;
  insert into public.gallery_images(path, caption, audience, service_ids, account_ids, sort_order, created_by, author_name)
  values (p_path, nullif(trim(coalesce(p_caption, '')), ''), p_audience,
    case when p_audience = 'services_prefecture' then coalesce(p_service_ids, '{}') else '{}' end,
    case when p_audience = 'services_publics' then coalesce(p_account_ids, '{}') else '{}' end,
    coalesce((select min(sort_order) from public.gallery_images), 0) - 1, auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('gallery_add', 'gallery_images', v_id::text, null, jsonb_build_object('audience', p_audience), 'administration');
  return v_id;
end $$;

create or replace function public.gallery_image_update(p_id uuid, p_caption text, p_audience text, p_service_ids uuid[], p_account_ids uuid[], p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  if not private.gallery_manager() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  perform private.gallery_check(p_audience, p_service_ids, p_account_ids);
  select to_jsonb(g) into v_before from public.gallery_images g where id = p_id for update;
  if v_before is null then raise exception 'Image introuvable' using errcode = 'P0002'; end if;
  update public.gallery_images set caption = nullif(trim(coalesce(p_caption, '')), ''), audience = p_audience,
    service_ids = case when p_audience = 'services_prefecture' then coalesce(p_service_ids, '{}') else '{}' end,
    account_ids = case when p_audience = 'services_publics' then coalesce(p_account_ids, '{}') else '{}' end,
    active = coalesce(p_active, true), updated_at = now()
  where id = p_id;
  perform private.audit('gallery_update', 'gallery_images', p_id::text, v_before,
    (select to_jsonb(g) from public.gallery_images g where id = p_id), 'administration');
end $$;

-- Ordre d'affichage : la liste complète des identifiants, dans l'ordre voulu.
create or replace function public.gallery_reorder(p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.gallery_manager() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  update public.gallery_images g set sort_order = o.n::int from unnest(p_ids) with ordinality as o(id, n) where g.id = o.id;
end $$;

-- Retrait : la ligne est supprimée ici, le fichier par le client (politique de stockage).
create or replace function public.gallery_image_delete(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare g public.gallery_images;
begin
  if not private.gallery_manager() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  delete from public.gallery_images where id = p_id returning * into g;
  if g.id is null then raise exception 'Image introuvable' using errcode = 'P0002'; end if;
  perform private.audit('gallery_delete', 'gallery_images', p_id::text, to_jsonb(g), null, 'administration');
  return g.path;
end $$;

revoke all on function public.gallery_image_add(text, text, text, uuid[], uuid[]), public.gallery_image_update(uuid, text, text, uuid[], uuid[], boolean),
  public.gallery_reorder(uuid[]), public.gallery_image_delete(uuid) from public, anon;
grant execute on function public.gallery_image_add(text, text, text, uuid[], uuid[]), public.gallery_image_update(uuid, text, text, uuid[], uuid[], boolean),
  public.gallery_reorder(uuid[]), public.gallery_image_delete(uuid) to authenticated;

-- Cibles possibles (pour le formulaire) : services de la Préfecture et comptes des services publics.
create or replace function public.gallery_targets()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.gallery_manager() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return jsonb_build_object(
    'services', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.sort_order, s.name), '[]'::jsonb)
                 from public.services s where s.active and s.removed_at is null),
    'accounts', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) order by a.sort_order, a.name), '[]'::jsonb)
                 from public.budget_accounts a where a.active and a.kind = 'service'));
end $$;
revoke all on function public.gallery_targets() from public, anon;
grant execute on function public.gallery_targets() to authenticated;
