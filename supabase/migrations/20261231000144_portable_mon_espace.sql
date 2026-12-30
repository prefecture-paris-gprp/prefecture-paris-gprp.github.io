-- Version portable : le code se génère dans Mon espace (lien de la notification).
create or replace function public.portable_device_register(p_user uuid, p_session uuid, p_label text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_label text := left(coalesce(nullif(trim(p_label), ''), 'Téléphone'), 60);
begin
  insert into public.portable_devices(user_id, session_id, label) values (p_user, p_session, v_label) returning id into v_id;
  perform private.audit('portable_device_pair', 'portable_devices', v_id::text, null, jsonb_build_object('user_id', p_user, 'label', v_label), 'securite');
  perform private.notify(p_user, 'securite', 'Nouvel appareil portable connecté', v_label, '/mon-espace', 'high', 'portable_devices', v_id::text);
  return v_id;
end $$;

-- Version portable : code généré dans Mon espace ; usage unique ou plusieurs appareils, durée au choix.
alter table public.portable_codes add column if not exists max_uses int not null default 1 check (max_uses between 1 and 20),
  add column if not exists uses int not null default 0;
drop function if exists public.portable_code_create();
create or replace function public.portable_code_create(p_uses int default 1, p_hours int default 0)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_code text := ''; v_alpha text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v_exp timestamptz; b bytea;
begin
  perform private.require_perm('portable.access');
  if current_setting('app.view_as_real', true) is not null and current_setting('app.view_as_real', true) <> '' then
    raise exception 'Impossible en aperçu' using errcode = '42501';
  end if;
  if p_uses is null or p_uses not between 1 and 20 then raise exception 'Nombre d''utilisations : 1 à 20' using errcode = '22023'; end if;
  if p_hours is null or p_hours not in (0, 1, 24, 168) then raise exception 'Durée de validité invalide' using errcode = '22023'; end if;
  v_exp := now() + case when p_hours = 0 then interval '10 minutes' else make_interval(hours => p_hours) end;
  b := uuid_send(gen_random_uuid());
  for i in 0..7 loop v_code := v_code || substr(v_alpha, 1 + (get_byte(b, i) % 32), 1); end loop;
  update public.portable_codes set used_at = now() where user_id = v_uid and used_at is null;
  insert into public.portable_codes(code_hash, user_id, expires_at, max_uses) values (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), v_uid, v_exp, p_uses);
  perform private.audit('portable_code_create', 'portable_codes', v_uid::text, null, jsonb_build_object('expires_at', v_exp, 'max_uses', p_uses), 'securite');
  return jsonb_build_object('code', v_code, 'expires_at', v_exp, 'max_uses', p_uses);
end $$;
revoke all on function public.portable_code_create(int, int) from public, anon;
grant execute on function public.portable_code_create(int, int) to authenticated;

create or replace function public.portable_pair_claim(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare c public.portable_codes; v_email text; v_ok boolean;
begin
  if (select count(*) from public.portable_pair_failures where at > now() - interval '5 minutes') >= 30 then
    raise exception 'Trop de tentatives : réessayez dans quelques minutes' using errcode = '42501';
  end if;
  select * into c from public.portable_codes
  where code_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex') for update;
  if c.code_hash is null or c.used_at is not null or c.expires_at < now() or c.uses >= c.max_uses then
    insert into public.portable_pair_failures default values;
    delete from public.portable_pair_failures where at < now() - interval '1 hour';
    raise exception 'Code invalide ou expiré : générez-en un nouveau sur le site' using errcode = '22023';
  end if;
  update public.portable_codes set uses = uses + 1, used_at = case when uses + 1 >= max_uses then now() end where code_hash = c.code_hash;
  select exists (select 1 from public.profiles p where p.id = c.user_id and p.status = 'approved')
     and exists (select 1 from private.effective_permissions(c.user_id) e where e.permission_code = 'portable.access') into v_ok;
  if not v_ok then raise exception 'Accès à la version portable non autorisé pour ce compte' using errcode = '42501'; end if;
  select email into v_email from auth.users where id = c.user_id;
  return jsonb_build_object('user_id', c.user_id, 'email', v_email);
end $$;

