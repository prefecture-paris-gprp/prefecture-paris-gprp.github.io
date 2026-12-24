-- =============================================================================
-- 0127 — Rôles Discord lus à la connexion (sans bot).
-- La connexion Discord demande aussi « guilds.members.read ». Juste après la
-- connexion, la fonction discord-roles lit, avec le jeton Discord de la personne,
-- ses rôles sur le serveur configuré, et les enregistre ici (rôles à jour à
-- chaque connexion). Un rôle Discord de service public (budget_accounts.discord_role_id)
-- donne accès aux radiations de ce service (« demander »), comme pour les membres.
-- =============================================================================
alter table public.profiles add column if not exists discord_roles text[] not null default '{}',
  add column if not exists discord_roles_at timestamptz;

-- Serveur Discord dont on lit les rôles (identifiant public, aucun secret).
create or replace function public.discord_roles_config() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_any_perm(array['admin.settings', 'radiations.manage']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return jsonb_build_object('guild_id', nullif(private.setting('discord.roles') ->> 'guild_id', ''),
    'profils', (select count(*) from public.profiles where discord_roles_at is not null),
    'derniere_lecture', (select max(discord_roles_at) from public.profiles));
end $$;

create or replace function public.discord_roles_config_save(p_guild text) returns void language plpgsql security definer set search_path = '' as $$
declare v text := nullif(trim(coalesce(p_guild, '')), '');
begin
  if not private.has_any_perm(array['admin.settings', 'radiations.manage']) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if v is not null and v !~ '^[0-9]{5,25}$' then raise exception 'ID du serveur invalide (chiffres uniquement)' using errcode = '22023'; end if;
  insert into public.settings_versions(key, version, value, reason, created_by)
  select 'discord.roles', coalesce(max(version), 0) + 1, jsonb_build_object('guild_id', coalesce(v, '')), 'Serveur Discord des rôles', auth.uid()
  from public.settings_versions where key = 'discord.roles';
  perform private.audit('discord_roles_config_save', 'settings', 'discord.roles', null, jsonb_build_object('guild_id', v), 'admin');
end $$;

-- Pour la fonction discord-roles (clé de service) : les serveurs à lire
-- (serveur des services publics, serveur des dépôts de permis).
create or replace function public.discord_roles_guilds() returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct g), '{}') from (values (private.setting('discord.roles') ->> 'guild_id'), (private.setting('permis.depot') ->> 'guild_id')) v(g)
  where g ~ '^[0-9]{5,25}$'
$$;

-- Enregistrement des rôles lus (clé de service uniquement), après contrôle que
-- le compte Discord lu est bien celui du profil.
create or replace function public.discord_roles_store(p_user uuid, p_discord text, p_roles text[]) returns integer language plpgsql security definer set search_path = '' as $$
declare v_roles text[] := coalesce((select array_agg(distinct r order by r) from unnest(coalesce(p_roles, '{}')) r where r ~ '^[0-9]{5,25}$'), '{}');
begin
  update public.profiles set discord_roles = v_roles, discord_roles_at = now() where id = p_user and discord_id = p_discord;
  if not found then raise exception 'Compte Discord différent du profil' using errcode = '42501'; end if;
  perform private.service_autoapprove(p_discord);
  return cardinality(v_roles);
end $$;

revoke all on function public.discord_roles_guilds(), public.discord_roles_store(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.discord_roles_guilds(), public.discord_roles_store(uuid, text, text[]) to service_role;
revoke all on function public.discord_roles_config(), public.discord_roles_config_save(text) from public, anon;
grant execute on function public.discord_roles_config(), public.discord_roles_config_save(text) to authenticated;

-- Accès aux radiations : membres, accès ajoutés, et rôle Discord du service.
create or replace function private.radiation_accounts(p_user uuid)
returns table(account_id uuid, name text, level text, responsable boolean) language sql stable security definer set search_path = '' as $$
  with me as (select discord_id, discord_roles from public.profiles where id = p_user and status in ('pending', 'approved') and discord_id is not null),
  src as (
    select m.account_id, 'demander'::text as level, m.role = 'responsable' as resp from public.budget_account_members m, me
      where m.discord_id = me.discord_id and m.revoked_at is null
    union all
    select r.account_id, r.level, false from public.radiation_access r, me
      where r.discord_id = me.discord_id and r.revoked_at is null
    union all
    select b.id, 'demander', false from public.budget_accounts b, me
      where b.kind = 'service' and b.discord_role_id is not null and b.discord_role_id = any(me.discord_roles))
  select a.id, a.name, case when bool_or(s.level = 'demander') then 'demander' else 'voir' end, bool_or(s.resp)
  from src s join public.budget_accounts a on a.id = s.account_id and a.active
  group by a.id, a.name, a.sort_order order by a.sort_order, a.name
$$;

-- Approbation automatique : aussi pour un rôle Discord de service public.
create or replace function private.service_autoapprove(p_discord text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select p.id,
           coalesce((select b.name from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
             where m.discord_id = p.discord_id and m.revoked_at is null and b.active order by m.created_at limit 1),
             (select b.name from public.radiation_access x join public.budget_accounts b on b.id = x.account_id
             where x.discord_id = p.discord_id and x.revoked_at is null and b.active order by x.created_at limit 1),
             (select b.name from public.budget_accounts b where b.kind = 'service' and b.active and b.discord_role_id is not null
             and b.discord_role_id = any(p.discord_roles) order by b.sort_order limit 1)) as service
    from public.profiles p
    where p.discord_id = p_discord and p.status = 'pending' and p.access_kind = 'service'
    for update of p
  loop
    continue when r.service is null;
    update public.profiles set status = 'approved', approved_at = now(), approved_by = auth.uid(),
      company_name = coalesce(nullif(company_name, ''), r.service)
    where id = r.id;
    insert into public.access_events(user_id, action, from_status, to_status, reason, actor_id)
    values (r.id, 'status_changed', 'pending', 'approved', 'Rattachement au service public « ' || r.service || ' »', auth.uid());
    perform private.audit('account_status', 'profiles', r.id::text, jsonb_build_object('status', 'pending'),
      jsonb_build_object('status', 'approved', 'service', r.service), 'admin', 'Approbation automatique : rattachement au service public');
    perform private.notify(r.id, 'compte', 'Votre accès a été approuvé', 'Vous avez accès à l''espace « ' || r.service || ' ».', '/', 'high');
    n := n + 1;
  end loop;
  return n;
end $$;
