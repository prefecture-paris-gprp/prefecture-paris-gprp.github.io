-- Convoyage de fonds : le dirigeant d'une entreprise convoyeur peut ajouter des « collecteurs ».
-- Un collecteur accède uniquement à l'espace Convoyage de l'entreprise (collectes, rendez-vous,
-- passages, dépôts) : aucun accès à la gestion de l'entreprise (déclarations, salariés, livres…).

create table if not exists public.convoy_agents (
  id uuid primary key default gen_random_uuid(),
  convoy_id uuid not null references public.companies(id),
  discord_id text not null check (discord_id ~ '^[0-9]{5,25}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  added_by uuid references public.profiles(id),
  added_by_name text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by_name text
);
create unique index if not exists convoy_agents_active on public.convoy_agents(convoy_id, discord_id) where revoked_at is null;
alter table public.convoy_agents enable row level security;
revoke all on public.convoy_agents from anon, authenticated;

-- Dirigeant (accès « dirigeant », pas l'accès exceptionnel) d'une entreprise convoyeur active.
create or replace function private.convoy_leader(p_convoy uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_access a join public.profiles p on p.discord_id = a.discord_id
    where p.id = auth.uid() and p.status in ('pending', 'approved') and a.company_id = p_convoy and a.role = 'dirigeant'
      and not a.suspended and a.revoked_at is null and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()))
    and exists (select 1 from public.companies where id = p_convoy and convoyeur and active)
$$;

-- Collecteur actif de ce convoyeur.
create or replace function private.convoy_agent(p_convoy uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.convoy_agents g join public.profiles p on p.discord_id = g.discord_id
    where p.id = auth.uid() and p.status in ('pending', 'approved') and g.convoy_id = p_convoy and g.revoked_at is null)
    and exists (select 1 from public.companies where id = p_convoy and convoyeur and active)
$$;

-- Membre du convoyeur : accès à l'entreprise (dirigeant, accès exceptionnel) ou collecteur.
create or replace function private.convoy_member(p_convoy uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select (private.has_company_access(p_convoy) or private.convoy_agent(p_convoy))
    and exists (select 1 from public.companies where id = p_convoy and convoyeur and active)
$$;

create policy convoy_agents_read on public.convoy_agents for select to authenticated
  using (private.convoy_leader(convoy_id) or private.has_any_perm(array['convoy.manage', 'finance.read']));
grant select on public.convoy_agents to authenticated;

create or replace function public.convoy_agent_add(p_convoy uuid, p_discord text, p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; c public.companies;
begin
  if not (private.convoy_leader(p_convoy) or private.has_perm('convoy.manage')) then
    raise exception 'Réservé au dirigeant du convoyeur de fonds' using errcode = '42501';
  end if;
  select * into c from public.companies where id = p_convoy;
  if c.id is null or not c.convoyeur or not c.active then raise exception 'Entreprise non désignée convoyeur de fonds' using errcode = '22023'; end if;
  p_discord := trim(coalesce(p_discord, ''));
  if p_discord !~ '^[0-9]{5,25}$' then raise exception 'Identifiant Discord numérique attendu' using errcode = '22023'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if exists (select 1 from public.convoy_agents where convoy_id = p_convoy and discord_id = p_discord and revoked_at is null) then
    raise exception 'Cette personne est déjà collecteur' using errcode = '23505';
  end if;
  insert into public.convoy_agents(convoy_id, discord_id, name, added_by, added_by_name)
  values (p_convoy, p_discord, trim(p_name), auth.uid(), private.actor_name()) returning id into v_id;
  perform private.audit('convoy_agent_add', 'convoy_agents', v_id::text, null,
    jsonb_build_object('convoyeur', c.name, 'discord', p_discord, 'nom', trim(p_name)), 'convoyage');
  perform private.notify(p.id, 'fiscalite', 'Vous êtes collecteur pour ' || c.name, 'Accès à l''espace Convoyage de fonds (collectes, rendez-vous, dépôts).',
    '/convoyage/' || c.id, 'high', 'companies', c.id::text, 'convoy-agent-' || v_id)
  from public.profiles p where p.discord_id = p_discord;
  return v_id;
end $$;

create or replace function public.convoy_agent_remove(p_agent uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare g public.convoy_agents;
begin
  select * into g from public.convoy_agents where id = p_agent and revoked_at is null for update;
  if g.id is null then raise exception 'Collecteur introuvable' using errcode = 'P0002'; end if;
  if not (private.convoy_leader(g.convoy_id) or private.has_perm('convoy.manage')) then
    raise exception 'Réservé au dirigeant du convoyeur de fonds' using errcode = '42501';
  end if;
  update public.convoy_agents set revoked_at = now(), revoked_by_name = private.actor_name() where id = g.id;
  perform private.audit('convoy_agent_remove', 'convoy_agents', g.id::text, jsonb_build_object('discord', g.discord_id, 'nom', g.name), null,
    'convoyage', nullif(trim(coalesce(p_reason, '')), ''));
end $$;

-- Convoyeurs dont je suis collecteur (menu, page Convoyage).
create or replace function public.my_convoys()
returns table (company_id uuid, code text, name text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.name from public.convoy_agents g
  join public.profiles p on p.discord_id = g.discord_id
  join public.companies c on c.id = g.convoy_id
  where p.id = auth.uid() and p.status in ('pending', 'approved') and g.revoked_at is null and c.convoyeur and c.active
  order by c.name
$$;

revoke all on function public.convoy_agent_add(uuid, text, text), public.convoy_agent_remove(uuid, text), public.my_convoys() from public, anon;
grant execute on function public.convoy_agent_add(uuid, text, text), public.convoy_agent_remove(uuid, text), public.my_convoys() to authenticated;

-- Notifications de convoyage (lien vers l'espace Convoyage) : aussi aux collecteurs.
create or replace function private.notify_company(
  p_company uuid, p_category text, p_title text, p_link text, p_priority text default 'normal', p_dedupe text default null)
returns void language plpgsql security definer
set search_path = '' as $$
declare r record;
begin
  for r in select distinct p.id from public.company_access a
           join public.profiles p on p.discord_id = a.discord_id
           where a.company_id = p_company and not a.suspended and a.revoked_at is null
             and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now())
           union
           select p.id from public.convoy_agents g join public.profiles p on p.discord_id = g.discord_id
           where coalesce(p_link, '') like '/convoyage/%' and g.convoy_id = p_company and g.revoked_at is null
  loop
    perform private.notify(r.id, p_category, p_title, null, p_link, p_priority, 'companies', p_company::text, p_dedupe);
  end loop;
end $$;

-- Un collecteur n'est pas du personnel de la Préfecture, même approuvé.
create or replace function private.is_prefecture_staff(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = p_user and p.status = 'approved'
      and (p.grade_id is not null or p.service_id is not null
           or exists (select 1 from public.user_permissions up where up.user_id = p.id)
           or (coalesce(p.access_kind, 'prefecture') = 'prefecture'
               and not exists (select 1 from public.company_access a where a.discord_id = p.discord_id and a.revoked_at is null)
               and not exists (select 1 from public.budget_account_members m where m.discord_id = p.discord_id and m.revoked_at is null)
               and not exists (select 1 from public.convoy_agents g where g.discord_id = p.discord_id and g.revoked_at is null))))
$$;
