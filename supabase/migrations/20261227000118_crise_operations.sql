-- =============================================================================
-- 0118 — Opérations dans la gestion de crise ORSEC / NOVI.
-- Troisième type de dispositif (« OPERATION ») qui reprend tout le moteur
-- (services engagés, missions, carte, communications, journal, clôture), plus :
-- * des cibles : personnes (lien possible avec un signalement), commerces /
--   entreprises, lieux, avec un état et un résultat ;
-- * un journal des résultats saisis en direct par la Préfecture et par les
--   services engagés : interpellations, gardes à vue, contrôles, saisies
--   (stupéfiants, armes, numéraire, véhicules), fermetures administratives… ;
-- * un bilan chiffré calculé (totaux, par service, cibles).
-- Modèle fourni : « Opération place nette » (lutte contre les trafics).
-- Une fermeture administrative est enregistrée comme résultat : elle ne
-- modifie pas la fiche de l'entreprise.
-- =============================================================================

alter table public.crise_dispositifs drop constraint crise_dispositifs_type_check;
alter table public.crise_dispositifs add constraint crise_dispositifs_type_check check (type in ('ORSEC', 'NOVI', 'OPERATION'));
alter table public.crise_modeles drop constraint crise_modeles_type_check;
alter table public.crise_modeles add constraint crise_modeles_type_check check (type in ('ORSEC', 'NOVI', 'OPERATION'));

create or replace function private.crise_label(p_type text, p_name text) returns text language sql immutable as $$
  select case when p_type = 'OPERATION' then 'Opération' else p_type end || ' « ' || p_name || ' »'
$$;

create or replace function public.crise_dispositif_save(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d public.crise_dispositifs; v_type text := upper(coalesce(p ->> 'type', '')); v_level text := coalesce(nullif(p ->> 'level', ''), 'veille');
  v_ref text := upper(private.crise_txt(p, 'ref', 40)); v_planned timestamptz; s record; v_new public.crise_dispositifs;
  v_cat text := private.crise_check_enum(p ->> 'category', array['securite_publique', 'secours', 'administratif', 'menaces', 'naturels', 'technologiques', 'industriels', 'accidents'], 'Catégorie');
  v_fam text := coalesce(private.crise_check_enum(p ->> 'famille', array['generique', 'ordre_public', 'secours', 'naturel', 'incendie', 'accident', 'chimbio', 'seveso', 'menace', 'techno', 'pollution', 'administratif'], 'Famille de risque'), 'generique');
  v_grav text := private.crise_check_enum(p ->> 'gravity', array['mineure', 'moderee', 'grave', 'majeure'], 'Gravité');
  v_prio text := private.crise_check_enum(p ->> 'priority', array['basse', 'normale', 'haute', 'critique'], 'Priorité');
  v_zones jsonb := private.crise_zones(p -> 'zones'); v_alert jsonb := private.crise_alert(p -> 'alert'); v_spec jsonb := private.crise_obj(p -> 'specific');
begin
  if not private.crise_manager() then raise exception 'Permission refusée : crise.manage' using errcode = '42501'; end if;
  if v_type not in ('ORSEC', 'NOVI', 'OPERATION') then raise exception 'Type de dispositif : ORSEC, NOVI ou OPERATION' using errcode = '22023'; end if;
  if v_level not in ('veille', 'pre_alerte', 'activation', 'renforcee', 'levee') then raise exception 'Niveau de mobilisation inconnu' using errcode = '22023'; end if;
  if v_ref is not null and v_ref !~ '^[A-Z0-9][A-Z0-9 /_.-]{1,39}$' then raise exception 'Référence : lettres, chiffres, tirets' using errcode = '22023'; end if;
  begin v_planned := nullif(p ->> 'planned_at', '')::timestamptz; exception when others then raise exception 'Date d''activation prévue invalide' using errcode = '22023'; end;
  if p_id is null then
    insert into public.crise_dispositifs(ref, name, type, level, authority, reason, situation, zone, observations, consignes, planned_at, created_by_name,
      category, subcategory, famille, description, objective, nature, gravity, priority, trigger_conditions, closure_conditions, zones, alert, specific)
    values (coalesce(v_ref, private.new_ref(case when v_type = 'OPERATION' then 'OP' else v_type end)), private.crise_txt(p, 'name', 120, 'Nom du dispositif'), v_type, v_level,
      private.crise_txt(p, 'authority', 160), private.crise_txt(p, 'reason', 2000), private.crise_txt(p, 'situation', 8000), private.crise_txt(p, 'zone', 500),
      private.crise_txt(p, 'observations', 4000), private.crise_txt(p, 'consignes', 20000), v_planned, private.actor_name(),
      v_cat, private.crise_txt(p, 'subcategory', 80), v_fam, private.crise_txt(p, 'description', 6000), private.crise_txt(p, 'objective', 3000),
      private.crise_txt(p, 'nature', 200), v_grav, v_prio, private.crise_txt(p, 'trigger_conditions', 3000), private.crise_txt(p, 'closure_conditions', 3000),
      v_zones, v_alert, v_spec)
    returning * into v_new;
    perform private.crise_log(v_new.id, null, 'creation', 'Dispositif ' || private.crise_label(v_type, v_new.name) || ' créé (' || v_new.ref || ')', to_jsonb(v_new));
    perform private.audit('crise_creation', 'crise_dispositifs', v_new.id::text, null, to_jsonb(v_new), 'crise');
    return v_new.id;
  end if;
  d := private.crise_lock(p_id);
  update public.crise_dispositifs set ref = coalesce(v_ref, ref), name = private.crise_txt(p, 'name', 120, 'Nom du dispositif'), type = v_type, level = v_level,
    authority = private.crise_txt(p, 'authority', 160), reason = private.crise_txt(p, 'reason', 2000), situation = private.crise_txt(p, 'situation', 8000),
    zone = private.crise_txt(p, 'zone', 500), observations = private.crise_txt(p, 'observations', 4000), consignes = private.crise_txt(p, 'consignes', 20000),
    planned_at = v_planned, category = v_cat, subcategory = private.crise_txt(p, 'subcategory', 80), famille = v_fam,
    description = private.crise_txt(p, 'description', 6000), objective = private.crise_txt(p, 'objective', 3000), nature = private.crise_txt(p, 'nature', 200),
    gravity = v_grav, priority = v_prio, trigger_conditions = private.crise_txt(p, 'trigger_conditions', 3000),
    closure_conditions = private.crise_txt(p, 'closure_conditions', 3000), zones = v_zones, alert = v_alert, specific = v_spec, updated_at = now()
  where id = p_id returning * into v_new;
  if v_new.consignes is distinct from d.consignes then
    perform private.crise_log(p_id, null, 'consignes', 'Consignes générales modifiées', jsonb_build_object('avant', d.consignes, 'apres', v_new.consignes));
  end if;
  if v_new.level is distinct from d.level then
    perform private.crise_log(p_id, null, 'niveau', 'Niveau de mobilisation : ' || d.level || ' → ' || v_new.level, jsonb_build_object('avant', d.level, 'apres', v_new.level));
  end if;
  if v_new.gravity is distinct from d.gravity then
    perform private.crise_log(p_id, null, 'gravite', 'Gravité : ' || coalesce(d.gravity, '—') || ' → ' || coalesce(v_new.gravity, '—'), jsonb_build_object('avant', d.gravity, 'apres', v_new.gravity));
  end if;
  if (to_jsonb(v_new) - 'consignes' - 'level' - 'gravity' - 'updated_at') is distinct from (to_jsonb(d) - 'consignes' - 'level' - 'gravity' - 'updated_at') then
    perform private.crise_log(p_id, null, 'modification', 'Informations du dispositif modifiées',
      jsonb_build_object('avant', to_jsonb(d) - 'consignes' - 'modele_snapshot', 'apres', to_jsonb(v_new) - 'consignes' - 'modele_snapshot'));
  end if;
  if d.status = 'actif' and (v_new.consignes is distinct from d.consignes or v_new.level is distinct from d.level) then
    for s in select account_id from public.crise_services where dispositif_id = p_id and removed_at is null loop
      perform private.crise_notify_service(s.account_id, private.crise_label(v_new.type, v_new.name) || ' : '
        || case when v_new.level is distinct from d.level then 'niveau de mobilisation modifié' else 'consignes générales mises à jour' end,
        '/crise/' || p_id || '/service/' || s.account_id, 'crise-maj-' || p_id || '-' || extract(epoch from clock_timestamp())::bigint);
    end loop;
  end if;
  return p_id;
end $$;

create or replace function public.crise_modele_save(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare old public.crise_modeles; v_new public.crise_modeles; c jsonb := private.crise_modele_check(p);
  v_code text := upper(coalesce(private.crise_txt(p, 'code', 40), ''));
begin
  if not private.crise_manager() then raise exception 'Permission refusée : crise.manage' using errcode = '42501'; end if;
  if v_code = '' then v_code := 'M-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)); end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,39}$' then raise exception 'Code du modèle : lettres, chiffres et tirets' using errcode = '22023'; end if;
  if upper(coalesce(p ->> 'type', 'ORSEC')) not in ('ORSEC', 'NOVI', 'OPERATION') then raise exception 'Type : ORSEC, NOVI ou OPERATION' using errcode = '22023'; end if;
  if p_id is null then
    insert into public.crise_modeles(code, name, category, subcategory, famille, type, description, objective, nature, gravity, priority, trigger_conditions,
      closure_conditions, consignes, services, missions, specific, updated_by_name)
    values (v_code, private.crise_txt(p, 'name', 120, 'Nom du modèle'),
      coalesce(private.crise_check_enum(p ->> 'category', array['securite_publique', 'secours', 'administratif', 'menaces', 'naturels', 'technologiques', 'industriels', 'accidents'], 'Catégorie'), 'secours'),
      private.crise_txt(p, 'subcategory', 80),
      coalesce(private.crise_check_enum(p ->> 'famille', array['generique', 'ordre_public', 'secours', 'naturel', 'incendie', 'accident', 'chimbio', 'seveso', 'menace', 'techno', 'pollution', 'administratif'], 'Famille de risque'), 'generique'),
      upper(coalesce(p ->> 'type', 'ORSEC')), private.crise_txt(p, 'description', 6000), private.crise_txt(p, 'objective', 3000), private.crise_txt(p, 'nature', 200),
      coalesce(private.crise_check_enum(p ->> 'gravity', array['mineure', 'moderee', 'grave', 'majeure'], 'Gravité'), 'moderee'),
      coalesce(private.crise_check_enum(p ->> 'priority', array['basse', 'normale', 'haute', 'critique'], 'Priorité'), 'normale'),
      private.crise_txt(p, 'trigger_conditions', 3000), private.crise_txt(p, 'closure_conditions', 3000), private.crise_txt(p, 'consignes', 20000),
      c -> 'services', c -> 'missions', private.crise_obj(p -> 'specific'), private.actor_name())
    returning * into v_new;
    perform private.crise_log(null, null, 'modele_creation', 'Modèle de dispositif créé : ' || v_new.name, jsonb_build_object('modele', v_new.id, 'code', v_new.code));
    return v_new.id;
  end if;
  select * into old from public.crise_modeles where id = p_id for update;
  if old.id is null then raise exception 'Modèle introuvable' using errcode = 'P0002'; end if;
  update public.crise_modeles set code = v_code, name = private.crise_txt(p, 'name', 120, 'Nom du modèle'),
    category = coalesce(private.crise_check_enum(p ->> 'category', array['securite_publique', 'secours', 'administratif', 'menaces', 'naturels', 'technologiques', 'industriels', 'accidents'], 'Catégorie'), category),
    subcategory = private.crise_txt(p, 'subcategory', 80),
    famille = coalesce(private.crise_check_enum(p ->> 'famille', array['generique', 'ordre_public', 'secours', 'naturel', 'incendie', 'accident', 'chimbio', 'seveso', 'menace', 'techno', 'pollution', 'administratif'], 'Famille de risque'), 'generique'),
    type = upper(coalesce(p ->> 'type', 'ORSEC')), description = private.crise_txt(p, 'description', 6000), objective = private.crise_txt(p, 'objective', 3000),
    nature = private.crise_txt(p, 'nature', 200),
    gravity = coalesce(private.crise_check_enum(p ->> 'gravity', array['mineure', 'moderee', 'grave', 'majeure'], 'Gravité'), 'moderee'),
    priority = coalesce(private.crise_check_enum(p ->> 'priority', array['basse', 'normale', 'haute', 'critique'], 'Priorité'), 'normale'),
    trigger_conditions = private.crise_txt(p, 'trigger_conditions', 3000), closure_conditions = private.crise_txt(p, 'closure_conditions', 3000),
    consignes = private.crise_txt(p, 'consignes', 20000), services = c -> 'services', missions = c -> 'missions', specific = private.crise_obj(p -> 'specific'),
    version = version + 1, updated_at = now(), updated_by_name = private.actor_name()
  where id = p_id returning * into v_new;
  perform private.crise_log(null, null, 'modele_modification', 'Modèle de dispositif modifié : ' || v_new.name || ' (version ' || v_new.version || ')',
    jsonb_build_object('modele', v_new.id, 'avant', to_jsonb(old), 'apres', to_jsonb(v_new)));
  return p_id;
exception when unique_violation then
  raise exception 'Ce code de modèle est déjà utilisé' using errcode = '23505';
end $$;

-- -----------------------------------------------------------------------------
-- Cibles et résultats
-- -----------------------------------------------------------------------------
create table public.crise_op_cibles (
  id uuid primary key default gen_random_uuid(),
  dispositif_id uuid not null references public.crise_dispositifs(id),
  kind text not null check (kind in ('personne', 'commerce', 'lieu')),
  label text not null check (length(trim(label)) between 2 and 160),
  watch_id uuid references public.watchlist_entries(id),
  company_id uuid references public.companies(id),
  address text check (length(address) <= 300),
  notes text check (length(notes) <= 4000),
  account_id uuid references public.budget_accounts(id),
  status text not null default 'a_traiter' check (status in ('a_traiter', 'en_cours', 'traitee', 'interpellee', 'fermee', 'rien', 'absente')),
  result text check (length(result) <= 4000),
  created_at timestamptz not null default now(),
  created_by_name text,
  updated_at timestamptz not null default now(),
  updated_by_name text,
  removed_at timestamptz
);
create index crise_op_cibles_dispositif on public.crise_op_cibles(dispositif_id) where removed_at is null;

create table public.crise_op_faits (
  id uuid primary key default gen_random_uuid(),
  dispositif_id uuid not null references public.crise_dispositifs(id),
  account_id uuid references public.budget_accounts(id),
  cible_id uuid references public.crise_op_cibles(id),
  kind text not null check (kind in ('interpellation', 'garde_a_vue', 'controle_identite', 'controle_vehicule', 'controle_commerce', 'perquisition',
    'saisie_stupefiants', 'saisie_armes', 'saisie_numeraire', 'saisie_vehicule', 'saisie_autre', 'verbalisation', 'fermeture_administrative',
    'controle_fiscal', 'redressement', 'autre')),
  quantity numeric(14, 2) not null check (quantity > 0 and quantity <= 1000000000),
  location text check (length(location) <= 200),
  note text check (length(note) <= 2000),
  at timestamptz not null default now(),
  created_by_name text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancelled_by_name text,
  cancel_reason text
);
create index crise_op_faits_dispositif on public.crise_op_faits(dispositif_id, at desc);
create trigger crise_op_faits_no_delete before delete on public.crise_op_faits for each row execute function private.forbid_delete();
create trigger crise_op_cibles_no_delete before delete on public.crise_op_cibles for each row execute function private.forbid_delete();

alter table public.crise_op_cibles enable row level security;
alter table public.crise_op_faits enable row level security;
create policy crise_op_cibles_read on public.crise_op_cibles for select to authenticated using (private.can_read_crise(dispositif_id));
create policy crise_op_faits_read on public.crise_op_faits for select to authenticated using (private.can_read_crise(dispositif_id));
grant select on public.crise_op_cibles, public.crise_op_faits to authenticated;

create or replace function private.op_kind_label(p text) returns text language sql immutable as $$
  select case p
    when 'interpellation' then 'Interpellation' when 'garde_a_vue' then 'Garde à vue' when 'controle_identite' then 'Contrôle d''identité'
    when 'controle_vehicule' then 'Contrôle de véhicule' when 'controle_commerce' then 'Contrôle de commerce' when 'perquisition' then 'Perquisition'
    when 'saisie_stupefiants' then 'Saisie de stupéfiants' when 'saisie_armes' then 'Saisie d''armes' when 'saisie_numeraire' then 'Saisie de numéraire'
    when 'saisie_vehicule' then 'Saisie de véhicule' when 'saisie_autre' then 'Autre saisie' when 'verbalisation' then 'Verbalisation'
    when 'fermeture_administrative' then 'Fermeture administrative' when 'controle_fiscal' then 'Contrôle fiscal' when 'redressement' then 'Redressement / avoirs saisis'
    else 'Autre' end
$$;

-- Opération modifiable, avec contrôle du droit d'agir (Préfecture ou membre d'un service engagé).
create or replace function private.op_lock(p_dispositif uuid, p_account uuid, p_need_active boolean) returns public.crise_dispositifs
language plpgsql security definer set search_path = '' as $$
declare d public.crise_dispositifs;
begin
  d := private.crise_lock(p_dispositif);
  if d.type <> 'OPERATION' then raise exception 'Réservé aux opérations' using errcode = '22023'; end if;
  if p_account is null then
    if not private.crise_manager() then raise exception 'Permission refusée : crise.manage' using errcode = '42501'; end if;
  elsif not private.crise_service_reader(p_dispositif, p_account) then
    raise exception 'Votre service n’est pas engagé dans cette opération' using errcode = '42501';
  end if;
  if p_need_active and d.status <> 'actif' then raise exception 'L’opération n’est pas en cours' using errcode = '55000'; end if;
  return d;
end $$;

create or replace function public.crise_op_cible_save(p_id uuid, p_dispositif uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_kind text := lower(coalesce(p ->> 'kind', '')); v_watch uuid; v_company uuid; v_acc uuid; old public.crise_op_cibles; v_new public.crise_op_cibles; v_label text;
begin
  if p_id is not null then
    select * into old from public.crise_op_cibles where id = p_id and removed_at is null;
    if old.id is null then raise exception 'Cible introuvable' using errcode = 'P0002'; end if;
    p_dispositif := old.dispositif_id;
  end if;
  perform private.op_lock(p_dispositif, null, false);
  if v_kind not in ('personne', 'commerce', 'lieu') then raise exception 'Type de cible : personne, commerce ou lieu' using errcode = '22023'; end if;
  begin
    v_watch := nullif(p ->> 'watch_id', '')::uuid; v_company := nullif(p ->> 'company_id', '')::uuid; v_acc := nullif(p ->> 'account_id', '')::uuid;
  exception when others then raise exception 'Lien invalide' using errcode = '22023'; end;
  if v_watch is not null and (v_kind <> 'personne' or not exists (select 1 from public.watchlist_entries where id = v_watch)) then raise exception 'Signalement introuvable' using errcode = '22023'; end if;
  if v_company is not null and (v_kind <> 'commerce' or not exists (select 1 from public.companies where id = v_company)) then raise exception 'Entreprise introuvable' using errcode = '22023'; end if;
  if v_acc is not null and not exists (select 1 from public.crise_services where dispositif_id = p_dispositif and account_id = v_acc and removed_at is null) then
    raise exception 'Service non engagé dans l’opération' using errcode = '22023'; end if;
  v_label := private.crise_txt(p, 'label', 160, 'Nom de la cible');
  if p_id is null then
    insert into public.crise_op_cibles(dispositif_id, kind, label, watch_id, company_id, address, notes, account_id, created_by_name, updated_by_name)
    values (p_dispositif, v_kind, v_label, v_watch, v_company, private.crise_txt(p, 'address', 300), private.crise_txt(p, 'notes', 4000), v_acc, private.actor_name(), private.actor_name())
    returning * into v_new;
    perform private.crise_log(p_dispositif, v_acc, 'op_cible', 'Cible ajoutée : ' || v_label, to_jsonb(v_new));
  else
    update public.crise_op_cibles set kind = v_kind, label = v_label, watch_id = v_watch, company_id = v_company, address = private.crise_txt(p, 'address', 300),
      notes = private.crise_txt(p, 'notes', 4000), account_id = v_acc, updated_at = now(), updated_by_name = private.actor_name()
    where id = p_id returning * into v_new;
    perform private.crise_log(p_dispositif, v_acc, 'op_cible', 'Cible modifiée : ' || v_label, jsonb_build_object('avant', to_jsonb(old), 'apres', to_jsonb(v_new)));
  end if;
  return v_new.id;
end $$;

create or replace function public.crise_op_cible_remove(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.crise_op_cibles;
begin
  select * into c from public.crise_op_cibles where id = p_id and removed_at is null;
  if c.id is null then raise exception 'Cible introuvable' using errcode = 'P0002'; end if;
  perform private.op_lock(c.dispositif_id, null, false);
  update public.crise_op_cibles set removed_at = now(), updated_by_name = private.actor_name() where id = p_id;
  perform private.crise_log(c.dispositif_id, null, 'op_cible', 'Cible retirée : ' || c.label || coalesce(' (' || nullif(trim(p_reason), '') || ')', ''), null);
end $$;

-- État d'une cible : Préfecture ou service engagé (p_account = service qui agit).
create or replace function public.crise_op_cible_status(p_id uuid, p_account uuid, p_status text, p_result text)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.crise_op_cibles;
begin
  select * into c from public.crise_op_cibles where id = p_id and removed_at is null;
  if c.id is null then raise exception 'Cible introuvable' using errcode = 'P0002'; end if;
  perform private.op_lock(c.dispositif_id, p_account, p_account is not null);
  if p_status not in ('a_traiter', 'en_cours', 'traitee', 'interpellee', 'fermee', 'rien', 'absente') then raise exception 'État inconnu' using errcode = '22023'; end if;
  if length(p_result) > 4000 then raise exception 'Texte trop long' using errcode = '22023'; end if;
  update public.crise_op_cibles set status = p_status, result = coalesce(nullif(trim(coalesce(p_result, '')), ''), result), updated_at = now(), updated_by_name = private.actor_name()
  where id = p_id;
  perform private.crise_log(c.dispositif_id, p_account, 'op_cible', 'Cible « ' || c.label || ' » : ' || replace(p_status, '_', ' ') || coalesce(' — ' || nullif(trim(p_result), ''), ''), null);
end $$;

create or replace function public.crise_op_fait_add(p_dispositif uuid, p_account uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_kind text := lower(coalesce(p ->> 'kind', '')); v_q numeric; v_cible uuid; v_at timestamptz; v_new public.crise_op_faits;
begin
  perform private.op_lock(p_dispositif, p_account, true);
  if v_kind not in ('interpellation', 'garde_a_vue', 'controle_identite', 'controle_vehicule', 'controle_commerce', 'perquisition',
    'saisie_stupefiants', 'saisie_armes', 'saisie_numeraire', 'saisie_vehicule', 'saisie_autre', 'verbalisation', 'fermeture_administrative',
    'controle_fiscal', 'redressement', 'autre') then raise exception 'Type de résultat inconnu' using errcode = '22023'; end if;
  begin v_q := coalesce(nullif(p ->> 'quantity', '')::numeric, 1); exception when others then raise exception 'Quantité invalide' using errcode = '22023'; end;
  if v_q <= 0 or v_q > 1000000000 then raise exception 'Quantité invalide' using errcode = '22023'; end if;
  begin v_cible := nullif(p ->> 'cible_id', '')::uuid; v_at := coalesce(nullif(p ->> 'at', '')::timestamptz, now());
  exception when others then raise exception 'Cible ou heure invalide' using errcode = '22023'; end;
  if v_at > now() + interval '5 minutes' then raise exception 'Heure dans le futur' using errcode = '22023'; end if;
  if v_cible is not null and not exists (select 1 from public.crise_op_cibles where id = v_cible and dispositif_id = p_dispositif and removed_at is null) then
    raise exception 'Cible introuvable' using errcode = '22023'; end if;
  if v_kind in ('autre', 'saisie_autre') and private.crise_txt(p, 'note', 2000) is null then raise exception 'Précisez la nature' using errcode = '22023'; end if;
  insert into public.crise_op_faits(dispositif_id, account_id, cible_id, kind, quantity, location, note, at, created_by_name)
  values (p_dispositif, p_account, v_cible, v_kind, round(v_q, 2), private.crise_txt(p, 'location', 200), private.crise_txt(p, 'note', 2000), v_at, private.actor_name())
  returning * into v_new;
  perform private.crise_log(p_dispositif, p_account, 'op_resultat', private.op_kind_label(v_kind) || ' × ' || trim(to_char(v_new.quantity, 'FM999999999990.##'))
    || coalesce(' — ' || v_new.note, ''), to_jsonb(v_new));
  return v_new.id;
end $$;

create or replace function public.crise_op_fait_cancel(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare f public.crise_op_faits;
begin
  select * into f from public.crise_op_faits where id = p_id and cancelled_at is null;
  if f.id is null then raise exception 'Résultat introuvable ou déjà annulé' using errcode = 'P0002'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif d’annulation obligatoire' using errcode = '22023'; end if;
  -- La Préfecture, ou le service qui l'a saisi.
  if private.crise_manager() then perform private.op_lock(f.dispositif_id, null, false);
  elsif f.account_id is not null then perform private.op_lock(f.dispositif_id, f.account_id, true);
  else raise exception 'Permission refusée' using errcode = '42501'; end if;
  update public.crise_op_faits set cancelled_at = now(), cancelled_by_name = private.actor_name(), cancel_reason = left(trim(p_reason), 500) where id = p_id;
  perform private.crise_log(f.dispositif_id, f.account_id, 'op_resultat', 'Résultat annulé : ' || private.op_kind_label(f.kind) || ' (' || trim(p_reason) || ')', null);
end $$;

-- Bilan chiffré de l'opération.
create or replace function public.crise_op_bilan(p_dispositif uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare d public.crise_dispositifs;
begin
  select * into d from public.crise_dispositifs where id = p_dispositif;
  if d.id is null or not private.can_read_crise(p_dispositif) then raise exception 'Opération introuvable' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'totaux', coalesce((select jsonb_object_agg(kind, q) from (select kind, sum(quantity) q from public.crise_op_faits
      where dispositif_id = p_dispositif and cancelled_at is null group by kind) x), '{}'::jsonb),
    'resultats', (select count(*) from public.crise_op_faits where dispositif_id = p_dispositif and cancelled_at is null),
    'services', coalesce((select jsonb_agg(jsonb_build_object('account_id', s.account_id, 'name', coalesce(b.name, 'Préfecture'), 'totaux', s.t) order by coalesce(b.name, 'Préfecture'))
      from (select account_id, jsonb_object_agg(kind, q) t from (select account_id, kind, sum(quantity) q from public.crise_op_faits
        where dispositif_id = p_dispositif and cancelled_at is null group by account_id, kind) y group by account_id) s
      left join public.budget_accounts b on b.id = s.account_id), '[]'::jsonb),
    'cibles', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.crise_op_cibles
      where dispositif_id = p_dispositif and removed_at is null group by status) z), '{}'::jsonb),
    'cibles_total', (select count(*) from public.crise_op_cibles where dispositif_id = p_dispositif and removed_at is null),
    'services_engages', (select count(*) from public.crise_services where dispositif_id = p_dispositif and removed_at is null));
end $$;

revoke all on function private.op_lock(uuid, uuid, boolean), private.op_kind_label(text) from public, anon;
revoke all on function public.crise_op_cible_save(uuid, uuid, jsonb), public.crise_op_cible_remove(uuid, text), public.crise_op_cible_status(uuid, uuid, text, text),
  public.crise_op_fait_add(uuid, uuid, jsonb), public.crise_op_fait_cancel(uuid, text), public.crise_op_bilan(uuid) from public, anon;
grant execute on function public.crise_op_cible_save(uuid, uuid, jsonb), public.crise_op_cible_remove(uuid, text), public.crise_op_cible_status(uuid, uuid, text, text),
  public.crise_op_fait_add(uuid, uuid, jsonb), public.crise_op_fait_cancel(uuid, text), public.crise_op_bilan(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Modèle fourni
-- -----------------------------------------------------------------------------
insert into public.crise_modeles(code, name, category, subcategory, famille, type, description, objective, nature, gravity, priority, trigger_conditions,
  closure_conditions, consignes, services, missions, specific, builtin, updated_by_name)
select x ->> 'code', x ->> 'name', x ->> 'category', x ->> 'subcategory', x ->> 'famille', x ->> 'type', x ->> 'description', x ->> 'objective', x ->> 'nature',
  x ->> 'gravity', x ->> 'priority', x ->> 'trigger_conditions', x ->> 'closure_conditions', x ->> 'consignes',
  (private.crise_modele_check(x)) -> 'services', (private.crise_modele_check(x)) -> 'missions', x -> 'specific', true, 'Préfecture de police'
from jsonb_array_elements($seed$[
{"code": "SP-PLACE-NETTE", "category": "securite_publique", "subcategory": "Lutte contre les trafics", "famille": "ordre_public", "type": "OPERATION",
 "name": "Opération place nette (lutte contre les trafics de stupéfiants)",
 "description": "Opération coup de poing de grande ampleur sur un quartier ou des points de deal : occupation du terrain, contrôles, interpellations, perquisitions, contrôle des commerces et des flux financiers.",
 "objective": "Démanteler les points de deal, interpeller les trafiquants, saisir produits, armes et avoirs, et fermer les commerces servant au blanchiment.",
 "nature": "Opération de sécurité publique ciblée", "gravity": "grave", "priority": "haute",
 "trigger_conditions": "Décision du préfet, en lien avec le parquet, sur un secteur identifié.",
 "closure_conditions": "Objectifs atteints sur les cibles, bilan transmis au préfet et au parquet.",
 "consignes": "Confidentialité absolue avant le déclenchement : aucune information hors des services engagés.\nChaque résultat (interpellation, saisie, contrôle, fermeture) est saisi en direct dans l’onglet Opération.\nLes perquisitions se font sur réquisition ou autorisation du parquet.\nLes commerces suspects sont contrôlés ; la Préfecture décide des fermetures administratives.\nPoint de situation à la Préfecture toutes les heures.",
 "services": [
  {"key": "police", "label": "Police nationale", "match": ["police nationale", "police"], "required": true, "instructions": "Bouclage, contrôles, interpellations et perquisitions."},
  {"key": "gendarmerie", "label": "Gendarmerie nationale", "match": ["gendarmerie"], "required": false, "instructions": "Renfort du bouclage et contrôles routiers aux sorties du secteur."},
  {"key": "fipn", "label": "Force d’intervention de la police (FIPN)", "match": ["fipn", "raid"], "required": false, "instructions": "Interventions à risque (individus armés, retranchés)."},
  {"key": "gign", "label": "GIGN", "match": ["gign"], "required": false, "instructions": "Interventions à risque en zone gendarmerie."},
  {"key": "justice", "label": "Tribunal / parquet", "match": ["tribunal", "justice", "parquet"], "required": true, "instructions": "Réquisitions, gardes à vue, suites judiciaires."}],
 "missions": [
  {"title": "Bouclage du secteur", "description": "Fermer les accès et contrôler les entrées et sorties.", "service": "police", "priority": "critique", "responsible": "", "due_minutes": 15},
  {"title": "Démantèlement des points de deal", "description": "Investir les points de deal, interpeller, saisir produits, armes et numéraire.", "service": "police", "priority": "critique", "responsible": "", "due_minutes": 60},
  {"title": "Perquisitions ciblées", "description": "Perquisitions sur les cibles désignées.", "service": "police", "priority": "haute", "responsible": "", "due_minutes": 120},
  {"title": "Contrôles routiers", "description": "Contrôles des véhicules en sortie de secteur.", "service": "gendarmerie", "priority": "normale", "responsible": "", "due_minutes": 30},
  {"title": "Réquisitions et suites judiciaires", "description": "Réquisitions, avis de garde à vue, orientation des procédures.", "service": "justice", "priority": "haute", "responsible": "", "due_minutes": null}],
 "specific": {}}
]$seed$::jsonb) x
on conflict (code) do nothing;

-- Mises à jour en direct de l'onglet Opération.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['crise_op_cibles', 'crise_op_faits'] loop
      execute format('alter publication supabase_realtime add table public.%I', t);
    end loop;
  end if;
end $$;
