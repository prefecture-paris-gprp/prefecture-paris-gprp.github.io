-- Identités citoyennes : correction à la main par un agent (lecture automatique erronée).
create or replace function public.citizen_identity_correct(p_user uuid, p_fields jsonb, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare old public.citizen_identities; i public.citizen_identities; v_birth date; v_height int;
  v_num text := upper(regexp_replace(coalesce(p_fields ->> 'id_number', ''), '[^A-Za-z0-9]', '', 'g'));
begin
  perform private.require_perm('citizens.identities');
  select * into old from public.citizen_identities where profile_id = p_user for update;
  if old.profile_id is null then raise exception 'Identité introuvable' using errcode = 'P0002'; end if;
  if coalesce(trim(p_fields ->> 'last_name'), '') = '' or coalesce(trim(p_fields ->> 'first_name'), '') = '' then
    raise exception 'Nom et prénoms obligatoires' using errcode = '22023';
  end if;
  begin v_birth := nullif(p_fields ->> 'birth_date', '')::date; exception when others then v_birth := null; end;
  if v_birth is null or v_birth < date '1900-01-01' or v_birth > current_date then raise exception 'Date de naissance invalide' using errcode = '22023'; end if;
  if v_num !~ '^[A-Z0-9]{4,30}$' then raise exception 'Numéro du document invalide (lettres et chiffres, 4 à 30)' using errcode = '22023'; end if;
  if old.status = 'verifie' and exists (select 1 from public.citizen_identities x where x.id_number = v_num and x.status = 'verifie' and x.profile_id <> p_user) then
    raise exception 'Ce numéro de document est déjà vérifié pour un autre compte' using errcode = '22023';
  end if;
  begin v_height := nullif(p_fields ->> 'height_cm', '')::int; exception when others then v_height := null; end;
  if upper(coalesce(p_fields ->> 'sex', '')) not in ('', 'M', 'F', 'X') then raise exception 'Sexe invalide' using errcode = '22023'; end if;

  update public.citizen_identities set last_name = upper(trim(p_fields ->> 'last_name')), first_name = trim(p_fields ->> 'first_name'), birth_date = v_birth,
    sex = nullif(upper(trim(p_fields ->> 'sex')), ''), nationality = nullif(left(trim(coalesce(p_fields ->> 'nationality', '')), 60), ''),
    height_cm = case when v_height between 50 and 250 then v_height end, id_number = v_num
  where profile_id = p_user returning * into i;
  if i.status = 'verifie' then perform private.citizen_identity_apply(i); end if;
  perform private.audit('citizen_identity_correct', 'citizen_identities', p_user::text, to_jsonb(old) - 'ocr', to_jsonb(i) - 'ocr', 'citoyens', nullif(trim(p_note), ''));
end $$;
revoke all on function public.citizen_identity_correct(uuid, jsonb, text) from public, anon;
grant execute on function public.citizen_identity_correct(uuid, jsonb, text) to authenticated;
