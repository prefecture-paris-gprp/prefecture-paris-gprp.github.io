-- Version portable : reconnexion par identifiant + mot de passe créés sur le site principal.
-- Le navigateur du téléphone en jeu efface sa mémoire au redémarrage du serveur : la session
-- est perdue côté appareil. L'identifiant permet de se reconnecter sans repasser par le site.
-- Corrige aussi le comptage des échecs de code (l'exception annulait l'enregistrement).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.portable_logins (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  login text not null unique check (login ~ '^[a-z0-9._-]{3,32}$'),
  pass_hash text not null,
  failures int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.portable_logins enable row level security;
revoke all on public.portable_logins from anon, authenticated;

create or replace function public.portable_login_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'login', (select login from public.portable_logins where user_id = auth.uid()),
    'locked_until', (select locked_until from public.portable_logins where user_id = auth.uid() and locked_until > now()))
$$;

-- Création ou modification de l'identifiant et du mot de passe (mot de passe obligatoire à chaque fois).
create or replace function public.portable_login_set(p_login text, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_login text := lower(trim(coalesce(p_login, '')));
begin
  if not private.portable_allowed(auth.uid()) then raise exception 'Accès à la version portable non autorisé' using errcode = '42501'; end if;
  if v_login !~ '^[a-z0-9._-]{3,32}$' then
    raise exception 'Identifiant : 3 à 32 caractères (lettres, chiffres, point, tiret, tiret bas)' using errcode = '22023';
  end if;
  if length(coalesce(p_password, '')) < 8 or length(p_password) > 72 then raise exception 'Mot de passe : 8 caractères minimum' using errcode = '22023'; end if;
  if lower(p_password) = v_login or p_password ~ '^(.)\1+$' or lower(p_password) in ('12345678', '123456789', 'azertyuiop', 'motdepasse', 'password', 'prefecture')
  then raise exception 'Mot de passe trop simple : choisissez-en un autre' using errcode = '22023'; end if;
  if exists (select 1 from public.portable_logins where login = v_login and user_id <> auth.uid()) then
    raise exception 'Cet identifiant est déjà pris' using errcode = '23505';
  end if;
  insert into public.portable_logins(user_id, login, pass_hash) values (auth.uid(), v_login, extensions.crypt(p_password, extensions.gen_salt('bf', 8)))
  on conflict (user_id) do update set login = excluded.login, pass_hash = excluded.pass_hash, failures = 0, locked_until = null, updated_at = now();
  perform private.audit('portable_login_set', 'portable_logins', auth.uid()::text, null, jsonb_build_object('login', v_login), 'securite');
end $$;

create or replace function public.portable_login_delete() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.portable_logins where user_id = auth.uid();
  perform private.audit('portable_login_delete', 'portable_logins', auth.uid()::text, null, null, 'securite');
end $$;

-- Appelée par la fonction serveur d'appairage (rôle service) : renvoie {user_id, email} ou {error}.
-- Les échecs sont renvoyés (pas levés) pour que le compteur et le blocage soient bien enregistrés.
create or replace function public.portable_login_claim(p_login text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.portable_logins; v_email text;
begin
  if (select count(*) from public.portable_pair_failures where at > now() - interval '5 minutes') >= 30 then
    return jsonb_build_object('error', 'Trop de tentatives : réessayez dans quelques minutes');
  end if;
  select * into r from public.portable_logins where login = lower(trim(coalesce(p_login, ''))) for update;
  if r.user_id is null then
    insert into public.portable_pair_failures default values;
    return jsonb_build_object('error', 'Identifiant ou mot de passe incorrect');
  end if;
  if r.locked_until > now() then
    return jsonb_build_object('error', 'Connexion bloquée après plusieurs erreurs : réessayez après ' || to_char(r.locked_until at time zone 'Europe/Paris', 'HH24:MI') || ' ou utilisez un code du site');
  end if;
  if r.pass_hash <> extensions.crypt(coalesce(p_password, ''), r.pass_hash) then
    insert into public.portable_pair_failures default values;
    if r.failures + 1 >= 5 then
      update public.portable_logins set failures = 0, locked_until = now() + interval '15 minutes' where user_id = r.user_id;
      perform private.notify(r.user_id, 'securite', 'Connexion portable bloquée', '5 mots de passe erronés : connexion par identifiant bloquée 15 minutes.', '/version-portable', 'high', 'portable_logins', r.user_id::text);
    else
      update public.portable_logins set failures = failures + 1 where user_id = r.user_id;
    end if;
    return jsonb_build_object('error', 'Identifiant ou mot de passe incorrect');
  end if;
  update public.portable_logins set failures = 0, locked_until = null where user_id = r.user_id;
  if not private.portable_allowed(r.user_id) then return jsonb_build_object('error', 'Accès à la version portable non autorisé pour ce compte'); end if;
  select email into v_email from auth.users where id = r.user_id;
  return jsonb_build_object('user_id', r.user_id, 'email', v_email);
end $$;

-- Connexion par identifiant : l'ancienne entrée du même appareil (même nom) est remplacée, sans nouvelle alerte.
create or replace function public.portable_device_register_login(p_user uuid, p_session uuid, p_label text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_label text := left(coalesce(nullif(trim(p_label), ''), 'Téléphone'), 60); d record;
begin
  for d in select id, session_id from public.portable_devices where user_id = p_user and label = v_label and revoked_at is null for update loop
    update public.portable_devices set revoked_at = now() where id = d.id;
    if to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where id = $1' using d.session_id; end if;
  end loop;
  insert into public.portable_devices(user_id, session_id, label) values (p_user, p_session, v_label) returning id into v_id;
  perform private.audit('portable_device_login', 'portable_devices', v_id::text, null, jsonb_build_object('user_id', p_user, 'label', v_label), 'securite');
  return v_id;
end $$;

-- Code à usage unique : échecs renvoyés et non levés (le compteur anti-essais est enregistré).
create or replace function public.portable_pair_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.portable_codes; v_email text;
begin
  if (select count(*) from public.portable_pair_failures where at > now() - interval '5 minutes') >= 30 then
    return jsonb_build_object('error', 'Trop de tentatives : réessayez dans quelques minutes');
  end if;
  select * into c from public.portable_codes
  where code_hash = encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex') for update;
  if c.code_hash is null or c.used_at is not null or c.expires_at < now() or c.uses >= c.max_uses then
    insert into public.portable_pair_failures default values;
    delete from public.portable_pair_failures where at < now() - interval '1 hour';
    return jsonb_build_object('error', 'Code invalide ou expiré : générez-en un nouveau sur le site');
  end if;
  update public.portable_codes set uses = uses + 1, used_at = case when uses + 1 >= max_uses then now() end where code_hash = c.code_hash;
  if not private.portable_allowed(c.user_id) then return jsonb_build_object('error', 'Accès à la version portable non autorisé pour ce compte'); end if;
  select email into v_email from auth.users where id = c.user_id;
  return jsonb_build_object('user_id', c.user_id, 'email', v_email);
end $$;

revoke all on function public.portable_login_claim(text, text) from public, anon, authenticated;
revoke all on function public.portable_device_register_login(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.portable_pair_claim(text) from public, anon, authenticated;
grant execute on function public.portable_login_claim(text, text), public.portable_device_register_login(uuid, uuid, text), public.portable_pair_claim(text) to service_role;
revoke all on function public.portable_login_status(), public.portable_login_set(text, text), public.portable_login_delete() from public, anon;
grant execute on function public.portable_login_status(), public.portable_login_set(text, text), public.portable_login_delete() to authenticated;
