-- =============================================================================
-- 0104 — Associations.
--  * Fiche association (nom, objet, siège), créée par la Préfecture
--    (« associations.manage »), au même niveau que les entreprises mais sans
--    fiscalité : aucune déclaration, relance ni majoration.
--  * Bureau : accès par identifiant Discord (président, trésorier, secrétaire,
--    membre du bureau en lecture). Le compte peut rester « en attente » côté
--    Préfecture, comme un dirigeant d'entreprise.
--  * Registre des membres : numéro d'ordre, date d'adhésion, sortie motivée ;
--    rien n'est supprimé.
--  * Journal des opérations : cotisations, dons, subventions, recettes,
--    dépenses. Chaque opération porte sa date et son heure (déclarées) et
--    l'horodatage serveur de son enregistrement, avec son auteur. Une
--    opération ne se modifie pas et ne se supprime pas : elle s'annule avec
--    un motif (trace conservée).
--  * Licences et autorisations : un type de demande peut être ouvert aux
--    associations ; la demande est rattachée à l'association et suivie par
--    tout son bureau, instruite dans « Licences et autorisations ».
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('associations.manage', 'Associations', 'Gérer les associations',
   'Créer les associations, désigner leur bureau, suspendre ou dissoudre, consulter leurs registres et comptes.', false)
on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table public.associations (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (length(trim(name)) between 2 and 120),
  objet text check (objet is null or length(objet) <= 2000),
  siege text check (siege is null or length(siege) <= 200),
  status text not null default 'active' check (status in ('active', 'suspendue', 'dissoute')),
  status_reason text,
  created_at timestamptz not null default now(),
  created_by_name text,
  updated_at timestamptz not null default now()
);
create unique index associations_name_key on public.associations (lower(trim(name)));

create table public.association_access (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  discord_id text not null check (discord_id ~ '^[0-9]{5,25}$'),
  rp_name text not null check (length(trim(rp_name)) between 1 and 120),
  role text not null check (role in ('president', 'tresorier', 'secretaire', 'membre')),
  granted_at timestamptz not null default now(),
  granted_by_name text,
  revoked_at timestamptz,
  revoked_by_name text,
  revoke_reason text
);
create unique index association_access_active on public.association_access (association_id, discord_id) where revoked_at is null;
create unique index association_access_president on public.association_access (association_id) where revoked_at is null and role = 'president';
create index association_access_discord on public.association_access (discord_id) where revoked_at is null;

create table public.association_members (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  numero int not null,
  nom text not null check (length(trim(nom)) between 1 and 120),
  discord_id text check (discord_id is null or discord_id ~ '^[0-9]{5,25}$'),
  qualite text not null default 'Membre' check (length(trim(qualite)) between 1 and 60),
  joined_at timestamptz not null,
  left_at timestamptz,
  left_reason text,
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by_name text,
  updated_at timestamptz not null default now(),
  updated_by_name text,
  unique (association_id, numero)
);

create table public.association_entries (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  ref text not null unique,
  kind text not null check (kind in ('cotisation', 'don', 'subvention', 'recette', 'depense')),
  amount bigint not null check (amount > 0 and amount <= 1000000000000),
  occurred_at timestamptz not null,
  label text not null check (length(trim(label)) between 1 and 200),
  counterparty text check (counterparty is null or length(counterparty) <= 120),
  member_id uuid references public.association_members(id),
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null,
  created_by_name text,
  cancelled_at timestamptz,
  cancelled_by_name text,
  cancel_reason text
);
create index association_entries_assoc on public.association_entries (association_id, occurred_at desc);

alter table public.licence_types add column for_associations boolean not null default false;
alter table public.licence_requests add column association_id uuid references public.associations(id);

-- Journal : ni suppression, ni modification (hors annulation unique).
create or replace function private.association_entry_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Une opération enregistrée ne peut pas être supprimée : annulez-la' using errcode = '42501';
  end if;
  if old.cancelled_at is not null
     or (to_jsonb(new) - array['cancelled_at', 'cancelled_by_name', 'cancel_reason'])
        is distinct from (to_jsonb(old) - array['cancelled_at', 'cancelled_by_name', 'cancel_reason']) then
    raise exception 'Une opération enregistrée ne peut pas être modifiée' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger association_entries_guard before update or delete on public.association_entries
  for each row execute function private.association_entry_guard();

create or replace function private.association_member_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Le registre des membres est conservé : enregistrez une sortie' using errcode = '42501';
end $$;
create trigger association_members_no_delete before delete on public.association_members
  for each row execute function private.association_member_guard();

-- -----------------------------------------------------------------------------
-- Droits
-- -----------------------------------------------------------------------------
create or replace function private.association_role(p_assoc uuid) returns text
language sql stable security definer set search_path = '' as $$
  select a.role from public.association_access a
    join public.profiles p on p.discord_id = a.discord_id
   where p.id = auth.uid() and p.status in ('pending', 'approved') and a.association_id = p_assoc and a.revoked_at is null
   limit 1
$$;

create or replace function private.has_association_access(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.association_role(p_assoc) is not null
$$;

create or replace function private.can_read_association(p_assoc uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has_perm('associations.manage') or private.has_association_access(p_assoc)
$$;

-- Écriture par le bureau : 'compta' (président, trésorier), 'registre'
-- (président, secrétaire), 'bureau' (président). Association active exigée.
create or replace function private.association_require(p_assoc uuid, p_what text) returns public.associations
language plpgsql stable security definer set search_path = '' as $$
declare a public.associations; v_role text := private.association_role(p_assoc);
begin
  select * into a from public.associations where id = p_assoc;
  if a.id is null then raise exception 'Association introuvable' using errcode = 'P0002'; end if;
  if p_what = 'bureau' and private.has_perm('associations.manage') then return a; end if;
  if v_role is null or not (v_role = 'president'
     or (p_what = 'compta' and v_role = 'tresorier') or (p_what = 'registre' and v_role = 'secretaire')) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  if a.status <> 'active' then
    raise exception 'Association %, aucune écriture possible', case a.status when 'suspendue' then 'suspendue' else 'dissoute' end using errcode = '22023';
  end if;
  return a;
end $$;

alter table public.associations enable row level security;
alter table public.association_access enable row level security;
alter table public.association_members enable row level security;
alter table public.association_entries enable row level security;
create policy associations_read on public.associations for select to authenticated
  using (private.can_read_association(id) or private.has_perm('licences.manage'));
create policy association_access_read on public.association_access for select to authenticated using (private.can_read_association(association_id));
create policy association_members_read on public.association_members for select to authenticated using (private.can_read_association(association_id));
create policy association_entries_read on public.association_entries for select to authenticated using (private.can_read_association(association_id));
grant select on public.associations, public.association_access, public.association_members, public.association_entries to authenticated;

-- -----------------------------------------------------------------------------
-- Fonctions
-- -----------------------------------------------------------------------------
create or replace function public.my_associations()
returns table(association_id uuid, code text, name text, role text, status text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.code, s.name, a.role, s.status
    from public.association_access a
    join public.profiles p on p.discord_id = a.discord_id
    join public.associations s on s.id = a.association_id
   where p.id = auth.uid() and p.status in ('pending', 'approved') and a.revoked_at is null and s.status <> 'dissoute'
   order by s.name
$$;

create or replace function private.association_notify_discord(p_discord text, p_title text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid;
begin
  for v_user in select id from public.profiles where discord_id = p_discord and status in ('pending', 'approved') loop
    perform private.notify(v_user, 'associations', p_title, null, p_link, 'normal');
  end loop;
end $$;

create or replace function public.association_access_grant(p_assoc uuid, p_discord text, p_name text, p_role text, p_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.associations; v_id uuid; v_old public.association_access; v_mgr boolean := private.has_perm('associations.manage');
begin
  a := private.association_require(p_assoc, 'bureau');
  if coalesce(p_discord, '') !~ '^[0-9]{5,25}$' then
    raise exception 'Identifiant Discord invalide (identifiant numérique attendu, pas un pseudonyme)' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Nom RP obligatoire' using errcode = '22023'; end if;
  if p_role not in ('president', 'tresorier', 'secretaire', 'membre') then raise exception 'Rôle invalide' using errcode = '22023'; end if;
  if p_role = 'president' and not v_mgr then raise exception 'Seule la Préfecture désigne le président' using errcode = '42501'; end if;
  select * into v_old from public.association_access where association_id = p_assoc and discord_id = p_discord and revoked_at is null;
  if v_old.role = 'president' and not v_mgr then raise exception 'Seule la Préfecture change le président' using errcode = '42501'; end if;
  if v_old.id is not null then
    update public.association_access set revoked_at = now(), revoked_by_name = private.actor_name(), revoke_reason = 'Changement de rôle' where id = v_old.id;
  end if;
  if p_role = 'president' then
    update public.association_access set revoked_at = now(), revoked_by_name = private.actor_name(),
           revoke_reason = coalesce(nullif(trim(p_reason), ''), 'Nouveau président')
     where association_id = p_assoc and role = 'president' and revoked_at is null;
  end if;
  insert into public.association_access(association_id, discord_id, rp_name, role, granted_by_name)
  values (p_assoc, p_discord, trim(p_name), p_role, private.actor_name()) returning id into v_id;
  perform private.audit('association_access_grant', 'associations', p_assoc::text, null,
    jsonb_build_object('discord_id', p_discord, 'rp_name', trim(p_name), 'role', p_role), 'associations', p_reason);
  perform private.association_notify_discord(p_discord, 'Accès à l''association ' || a.name, '/association/' || p_assoc);
  return v_id;
end $$;

create or replace function public.association_access_revoke(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.association_access;
begin
  select * into r from public.association_access where id = p_id and revoked_at is null for update;
  if r.id is null then raise exception 'Accès introuvable' using errcode = 'P0002'; end if;
  perform private.association_require(r.association_id, 'bureau');
  if r.role = 'president' and not private.has_perm('associations.manage') then
    raise exception 'Seule la Préfecture retire le président' using errcode = '42501';
  end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.association_access set revoked_at = now(), revoked_by_name = private.actor_name(), revoke_reason = trim(p_reason) where id = p_id;
  perform private.audit('association_access_revoke', 'associations', r.association_id::text,
    jsonb_build_object('discord_id', r.discord_id, 'role', r.role), null, 'associations', p_reason);
end $$;

create or replace function public.association_create(p_name text, p_objet text, p_siege text, p_president_discord text, p_president_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.require_perm('associations.manage');
  if coalesce(trim(p_name), '') = '' then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if exists (select 1 from public.associations where lower(trim(name)) = lower(trim(p_name))) then
    raise exception 'Une association porte déjà ce nom' using errcode = '23505';
  end if;
  insert into public.associations(code, name, objet, siege, created_by_name)
  values (private.new_ref('AS'), trim(p_name), nullif(trim(coalesce(p_objet, '')), ''), nullif(trim(coalesce(p_siege, '')), ''), private.actor_name())
  returning id into v_id;
  perform private.audit('association_create', 'associations', v_id::text, null, jsonb_build_object('name', trim(p_name)), 'associations');
  if nullif(trim(coalesce(p_president_discord, '')), '') is not null then
    perform public.association_access_grant(v_id, trim(p_president_discord), p_president_name, 'president', 'Création de l''association');
  end if;
  return v_id;
end $$;

create or replace function public.association_update(p_id uuid, p_name text, p_objet text, p_siege text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.associations;
begin
  a := private.association_require(p_id, 'bureau');
  if coalesce(trim(p_name), '') = '' then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if exists (select 1 from public.associations where lower(trim(name)) = lower(trim(p_name)) and id <> p_id) then
    raise exception 'Une association porte déjà ce nom' using errcode = '23505';
  end if;
  update public.associations set name = trim(p_name), objet = nullif(trim(coalesce(p_objet, '')), ''),
         siege = nullif(trim(coalesce(p_siege, '')), ''), updated_at = now() where id = p_id;
  perform private.audit('association_update', 'associations', p_id::text,
    jsonb_build_object('name', a.name, 'objet', a.objet, 'siege', a.siege),
    jsonb_build_object('name', trim(p_name), 'objet', p_objet, 'siege', p_siege), 'associations');
end $$;

create or replace function public.association_set_status(p_id uuid, p_status text, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.associations;
begin
  perform private.require_perm('associations.manage');
  select * into a from public.associations where id = p_id for update;
  if a.id is null then raise exception 'Association introuvable' using errcode = 'P0002'; end if;
  if p_status not in ('active', 'suspendue', 'dissoute') then raise exception 'Statut invalide' using errcode = '22023'; end if;
  if a.status = 'dissoute' then raise exception 'Une association dissoute ne peut plus changer de statut' using errcode = '22023'; end if;
  if p_status <> 'active' and coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.associations set status = p_status, status_reason = nullif(trim(coalesce(p_reason, '')), ''), updated_at = now() where id = p_id;
  perform private.audit('association_status', 'associations', p_id::text, jsonb_build_object('status', a.status),
    jsonb_build_object('status', p_status), 'associations', p_reason);
end $$;

create or replace function public.association_member_save(p_id uuid, p_assoc uuid, p_nom text, p_discord text, p_qualite text, p_joined_at timestamptz, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; m public.association_members; v_assoc uuid := p_assoc;
begin
  if p_id is not null then
    select * into m from public.association_members where id = p_id for update;
    if m.id is null then raise exception 'Membre introuvable' using errcode = 'P0002'; end if;
    v_assoc := m.association_id;
  end if;
  perform private.association_require(v_assoc, 'registre');
  if coalesce(trim(p_nom), '') = '' then raise exception 'Nom du membre obligatoire' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_discord, '')), '') is not null and trim(p_discord) !~ '^[0-9]{5,25}$' then
    raise exception 'Identifiant Discord invalide' using errcode = '22023';
  end if;
  if p_joined_at is null or p_joined_at > now() + interval '5 minutes' then
    raise exception 'Date d''adhésion invalide (pas de date future)' using errcode = '22023';
  end if;
  if p_id is null then
    perform 1 from public.associations where id = v_assoc for update;
    insert into public.association_members(association_id, numero, nom, discord_id, qualite, joined_at, note, created_by_name)
    values (v_assoc, coalesce((select max(numero) from public.association_members where association_id = v_assoc), 0) + 1,
            trim(p_nom), nullif(trim(coalesce(p_discord, '')), ''), coalesce(nullif(trim(coalesce(p_qualite, '')), ''), 'Membre'),
            p_joined_at, nullif(trim(coalesce(p_note, '')), ''), private.actor_name())
    returning id into v_id;
    perform private.audit('association_member_add', 'association_members', v_id::text, null, jsonb_build_object('nom', trim(p_nom)), 'associations');
  else
    if m.left_at is not null then raise exception 'Membre sorti : fiche close' using errcode = '22023'; end if;
    update public.association_members set nom = trim(p_nom), discord_id = nullif(trim(coalesce(p_discord, '')), ''),
           qualite = coalesce(nullif(trim(coalesce(p_qualite, '')), ''), 'Membre'), joined_at = p_joined_at,
           note = nullif(trim(coalesce(p_note, '')), ''), updated_at = now(), updated_by_name = private.actor_name()
     where id = p_id;
    perform private.audit('association_member_update', 'association_members', p_id::text,
      jsonb_build_object('nom', m.nom, 'qualite', m.qualite, 'joined_at', m.joined_at), jsonb_build_object('nom', trim(p_nom), 'qualite', p_qualite, 'joined_at', p_joined_at), 'associations');
  end if;
  return v_id;
end $$;

create or replace function public.association_member_leave(p_id uuid, p_left_at timestamptz, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.association_members;
begin
  select * into m from public.association_members where id = p_id for update;
  if m.id is null then raise exception 'Membre introuvable' using errcode = 'P0002'; end if;
  perform private.association_require(m.association_id, 'registre');
  if m.left_at is not null then raise exception 'Sortie déjà enregistrée' using errcode = '22023'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif de sortie obligatoire' using errcode = '22023'; end if;
  if p_left_at is null or p_left_at < m.joined_at or p_left_at > now() + interval '5 minutes' then
    raise exception 'Date de sortie invalide' using errcode = '22023';
  end if;
  update public.association_members set left_at = p_left_at, left_reason = trim(p_reason), updated_at = now(), updated_by_name = private.actor_name() where id = p_id;
  perform private.audit('association_member_leave', 'association_members', p_id::text, null, jsonb_build_object('left_at', p_left_at), 'associations', p_reason);
end $$;

create or replace function public.association_entry_add(p_assoc uuid, p_kind text, p_amount bigint, p_occurred_at timestamptz,
  p_label text, p_counterparty text, p_member uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.association_require(p_assoc, 'compta');
  if p_kind not in ('cotisation', 'don', 'subvention', 'recette', 'depense') then raise exception 'Type d''opération invalide' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant strictement positif requis' using errcode = '22023'; end if;
  if p_occurred_at is null or p_occurred_at > now() + interval '5 minutes' then
    raise exception 'Date et heure de l''opération invalides (pas de date future)' using errcode = '22023';
  end if;
  if coalesce(trim(p_label), '') = '' then raise exception 'Libellé obligatoire' using errcode = '22023'; end if;
  if p_member is not null and not exists (select 1 from public.association_members where id = p_member and association_id = p_assoc) then
    raise exception 'Membre introuvable dans le registre' using errcode = 'P0002';
  end if;
  if p_kind = 'cotisation' and p_member is null and coalesce(trim(p_counterparty), '') = '' then
    raise exception 'Cotisation : indiquez le membre' using errcode = '22023';
  end if;
  insert into public.association_entries(association_id, ref, kind, amount, occurred_at, label, counterparty, member_id, note, created_by, created_by_name)
  values (p_assoc, private.new_ref('AO'), p_kind, p_amount, p_occurred_at, trim(p_label),
          coalesce(nullif(trim(coalesce(p_counterparty, '')), ''), (select nom from public.association_members where id = p_member)),
          p_member, nullif(trim(coalesce(p_note, '')), ''), auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('association_entry_add', 'association_entries', v_id::text, null,
    jsonb_build_object('kind', p_kind, 'amount', p_amount, 'occurred_at', p_occurred_at), 'associations');
  return v_id;
end $$;

create or replace function public.association_entry_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.association_entries;
begin
  select * into e from public.association_entries where id = p_id for update;
  if e.id is null then raise exception 'Opération introuvable' using errcode = 'P0002'; end if;
  perform private.association_require(e.association_id, 'compta');
  if e.cancelled_at is not null then raise exception 'Opération déjà annulée' using errcode = '22023'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif d''annulation obligatoire' using errcode = '22023'; end if;
  update public.association_entries set cancelled_at = now(), cancelled_by_name = private.actor_name(), cancel_reason = trim(p_reason) where id = p_id;
  perform private.audit('association_entry_cancel', 'association_entries', p_id::text,
    jsonb_build_object('kind', e.kind, 'amount', e.amount), null, 'associations', p_reason);
end $$;

-- -----------------------------------------------------------------------------
-- Licences et autorisations : demandes au nom d'une association
-- -----------------------------------------------------------------------------
create or replace function private.can_read_licence(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.licence_requests r where r.id = p_id and (
    private.has_perm('licences.manage') or r.requester_profile = auth.uid()
    or (r.company_id is not null and private.has_company_access(r.company_id))
    or (r.association_id is not null and private.can_read_association(r.association_id))))
$$;

drop function public.licence_type_save(uuid, text, text, text, int, bigint, boolean, boolean);
create function public.licence_type_save(p_id uuid, p_name text, p_description text, p_documents text, p_validity int, p_fee bigint,
  p_for_companies boolean, p_active boolean, p_for_associations boolean default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id;
begin
  perform private.require_perm('licences.manage');
  if coalesce(trim(p_name), '') = '' then raise exception 'Nom obligatoire' using errcode = '22023'; end if;
  if v_id is null then
    insert into public.licence_types(name, description, documents, validity_months, fee, for_companies, active, for_associations)
    values (trim(p_name), nullif(trim(coalesce(p_description, '')), ''), nullif(trim(coalesce(p_documents, '')), ''), p_validity, p_fee,
            coalesce(p_for_companies, true), coalesce(p_active, true), coalesce(p_for_associations, false))
    returning id into v_id;
  else
    update public.licence_types set name = trim(p_name), description = nullif(trim(coalesce(p_description, '')), ''), documents = nullif(trim(coalesce(p_documents, '')), ''),
           validity_months = p_validity, fee = p_fee, for_companies = coalesce(p_for_companies, true), active = coalesce(p_active, true),
           for_associations = coalesce(p_for_associations, for_associations)
     where id = v_id;
    if not found then raise exception 'Type introuvable' using errcode = 'P0002'; end if;
  end if;
  perform private.audit('licence_type_save', 'licence_types', v_id::text, null, jsonb_build_object('name', p_name), 'licences');
  return v_id;
end $$;

drop function public.licence_request_submit(uuid, uuid, text, jsonb);
create function public.licence_request_submit(p_type uuid, p_company uuid, p_details text, p_files jsonb, p_association uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.licence_types; v_id uuid; a public.associations;
begin
  select * into t from public.licence_types where id = p_type and active;
  if t.id is null then raise exception 'Type de demande introuvable' using errcode = 'P0002'; end if;
  if p_association is not null then
    if not t.for_associations then raise exception 'Ce type de demande n''est pas ouvert aux associations' using errcode = '22023'; end if;
    if coalesce(private.association_role(p_association), '') not in ('president', 'tresorier', 'secretaire') then
      raise exception 'Seul le bureau de l''association peut déposer une demande' using errcode = '42501';
    end if;
    select * into a from public.associations where id = p_association;
    if a.status <> 'active' then raise exception 'Association suspendue ou dissoute' using errcode = '22023'; end if;
  elsif t.for_companies then
    if p_company is null or not private.has_company_access(p_company) then raise exception 'Choisissez une de vos entreprises' using errcode = '42501'; end if;
  elsif t.for_associations and not private.is_approved() and not private.is_company_user() then
    raise exception 'Choisissez une de vos associations' using errcode = '42501';
  elsif not private.is_approved() and not private.is_company_user() then raise exception 'Connexion requise' using errcode = '42501';
  end if;
  if coalesce(trim(p_details), '') = '' then raise exception 'Décrivez votre demande' using errcode = '22023'; end if;
  insert into public.licence_requests(ref, type_id, company_id, association_id, requester_profile, requester_name, details)
  values (private.new_ref('LIC'), p_type, case when p_association is null and t.for_companies then p_company end, p_association,
          auth.uid(), private.actor_name(), trim(p_details))
  returning id into v_id;
  perform private.licence_attach(v_id, p_files);
  perform private.notify_perm('licences.manage', 'licences', 'Nouvelle demande : ' || t.name || coalesce(' (' || a.name || ')', ''), null, '/autorisations/' || v_id);
  perform private.audit('licence_request_submit', 'licence_requests', v_id::text, null,
    jsonb_build_object('type', t.name, 'association', a.name), 'licences');
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------
revoke all on function private.association_role(uuid), private.has_association_access(uuid), private.can_read_association(uuid),
  private.association_require(uuid, text), private.association_notify_discord(text, text, text) from public;
grant execute on function private.association_role(uuid), private.has_association_access(uuid), private.can_read_association(uuid) to authenticated;
revoke all on function public.my_associations(), public.association_create(text, text, text, text, text), public.association_update(uuid, text, text, text),
  public.association_set_status(uuid, text, text), public.association_access_grant(uuid, text, text, text, text), public.association_access_revoke(uuid, text),
  public.association_member_save(uuid, uuid, text, text, text, timestamptz, text), public.association_member_leave(uuid, timestamptz, text),
  public.association_entry_add(uuid, text, bigint, timestamptz, text, text, uuid, text), public.association_entry_cancel(uuid, text),
  public.licence_type_save(uuid, text, text, text, int, bigint, boolean, boolean, boolean),
  public.licence_request_submit(uuid, uuid, text, jsonb, uuid) from public, anon;
grant execute on function public.my_associations(), public.association_create(text, text, text, text, text), public.association_update(uuid, text, text, text),
  public.association_set_status(uuid, text, text), public.association_access_grant(uuid, text, text, text, text), public.association_access_revoke(uuid, text),
  public.association_member_save(uuid, uuid, text, text, text, timestamptz, text), public.association_member_leave(uuid, timestamptz, text),
  public.association_entry_add(uuid, text, bigint, timestamptz, text, text, uuid, text), public.association_entry_cancel(uuid, text),
  public.licence_type_save(uuid, text, text, text, int, bigint, boolean, boolean, boolean),
  public.licence_request_submit(uuid, uuid, text, jsonb, uuid) to authenticated;
