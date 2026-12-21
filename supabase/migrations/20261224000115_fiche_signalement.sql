-- Fiches de signalement : photo et signalement détaillé (description physique, signes
-- distinctifs, dangerosité, véhicule, secteurs, conduite à tenir, service à prévenir).
-- La fiche (PNG / PDF) est dessinée dans le navigateur à partir de ces données.

alter table public.watchlist_entries
  add column if not exists photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}\.jpg$'),
  add column if not exists details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object');

-- Photos des personnes signalées : privées, lues par les habilités aux signalements.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('watchlist-photos', 'watchlist-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg'];
drop policy if exists watchlist_photos_read on storage.objects;
create policy watchlist_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'watchlist-photos' and private.has_any_perm(array['security.watchlist', 'security.watchlist_write']));
drop policy if exists watchlist_photos_insert on storage.objects;
create policy watchlist_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'watchlist-photos' and private.has_perm('security.watchlist_write') and name ~ '^[0-9a-f-]{36}\.jpg$');

-- Champs du signalement détaillé (texte court, sauf mention) et cases à cocher.
create or replace function private.watch_details(p jsonb) returns jsonb language plpgsql immutable set search_path = '' as $$
declare r jsonb := '{}'::jsonb; k text; v text;
  v_short text[] := array['sexe', 'taille', 'corpulence', 'cheveux', 'yeux', 'nationalite', 'vehicule', 'telephone', 'contact'];
  v_long text[] := array['signes', 'tenue', 'secteurs', 'antecedents', 'conduite'];
begin
  if p is null or jsonb_typeof(p) <> 'object' then return r; end if;
  foreach k in array v_short || v_long loop
    v := nullif(trim(p ->> k), '');
    if v is not null then
      if length(v) > (array[120, 600])[1 + (k = any(v_long))::int] then
        raise exception 'Champ « % » trop long', k using errcode = '22023';
      end if;
      r := r || jsonb_build_object(k, v);
    end if;
  end loop;
  foreach k in array array['arme', 'dangereux', 'fuite'] loop
    if coalesce((p ->> k)::boolean, false) then r := r || jsonb_build_object(k, true); end if;
  end loop;
  return r;
end $$;

create or replace function public.watchlist_save(p_id uuid, p_data jsonb, p_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.watchlist_entries; v public.watchlist_entries; v_photo text := nullif(p_data ->> 'photo_path', ''); v_det jsonb := private.watch_details(p_data -> 'details');
begin
  perform private.require_perm('security.watchlist_write');
  if coalesce(trim(p_data ->> 'last_name'), '') = '' or coalesce(trim(p_data ->> 'reason'), '') = '' then
    raise exception 'Nom et motif obligatoires' using errcode = '22023';
  end if;
  if not exists (select 1 from public.watchlist_levels where code = p_data ->> 'level' and active) then raise exception 'Niveau inconnu' using errcode = '22023'; end if;
  if v_photo is not null and v_photo !~ '^[0-9a-f-]{36}\.jpg$' then raise exception 'Photo invalide' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.watchlist_entries(ref, last_name, first_name, birth_date, discord_id, aliases, level, reason, instructions, valid_until, photo_path, details, created_by, created_by_name)
    values (private.new_ref('SIG'), trim(p_data ->> 'last_name'), nullif(trim(p_data ->> 'first_name'), ''), nullif(p_data ->> 'birth_date', '')::date,
      nullif(p_data ->> 'discord_id', ''), coalesce(array(select jsonb_array_elements_text(p_data -> 'aliases')), '{}'), p_data ->> 'level',
      trim(p_data ->> 'reason'), nullif(trim(p_data ->> 'instructions'), ''), nullif(p_data ->> 'valid_until', '')::date, v_photo, v_det, auth.uid(), private.actor_name())
    returning * into v;
    insert into public.watchlist_history(entry_id, action, after, actor_id, actor_name) values (v.id, 'creation', to_jsonb(v), auth.uid(), private.actor_name());
    perform private.notify_perm('security.watchlist_write', 'securite', 'Signalement ' || v.ref || ' à valider', null, '/securite/signalements', 'normal', 'watchlist_entries', v.id::text, 'sig-' || v.id);
  else
    if coalesce(trim(p_reason), '') = '' then raise exception 'Motif de modification obligatoire' using errcode = '22023'; end if;
    select * into old from public.watchlist_entries where id = p_id for update;
    if old.id is null or old.status not in ('a_valider', 'actif') then raise exception 'Signalement introuvable ou clos' using errcode = '22023'; end if;
    update public.watchlist_entries set last_name = trim(p_data ->> 'last_name'), first_name = nullif(trim(p_data ->> 'first_name'), ''),
      birth_date = nullif(p_data ->> 'birth_date', '')::date, discord_id = nullif(p_data ->> 'discord_id', ''),
      aliases = coalesce(array(select jsonb_array_elements_text(p_data -> 'aliases')), '{}'), level = p_data ->> 'level', reason = trim(p_data ->> 'reason'),
      instructions = nullif(trim(p_data ->> 'instructions'), ''), valid_until = nullif(p_data ->> 'valid_until', '')::date,
      photo_path = v_photo, details = v_det
    where id = p_id returning * into v;
    insert into public.watchlist_history(entry_id, action, before, after, reason, actor_id, actor_name) values (v.id, 'modification', to_jsonb(old), to_jsonb(v), p_reason, auth.uid(), private.actor_name());
  end if;
  perform private.audit(case when p_id is null then 'watchlist_create' else 'watchlist_update' end, 'watchlist_entries', v.id::text, to_jsonb(old), to_jsonb(v), 'securite', p_reason);
  return v.id;
end $$;
revoke all on function private.watch_details(jsonb) from public, anon;
