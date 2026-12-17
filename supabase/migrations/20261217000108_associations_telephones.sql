-- Associations : numéros de téléphone (en jeu) et « Voir en tant que » pour les associations.
--  * l'inscription d'un membre exige son numéro de téléphone ;
--  * une opération dont la personne n'est pas inscrite au registre exige ses nom et
--    prénom ainsi que son numéro de téléphone.

alter table public.association_members add column phone text
  check (phone is null or (length(phone) between 3 and 25 and phone ~ '^\+?[0-9][0-9 .()-]*$'));
alter table public.association_entries add column counterparty_phone text
  check (counterparty_phone is null or (length(counterparty_phone) between 3 and 25 and counterparty_phone ~ '^\+?[0-9][0-9 .()-]*$'));

-- Numéro normalisé (espaces réduits) ; null si vide ; erreur si invalide.
create or replace function private.assoc_phone(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := nullif(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'), '');
begin
  if v is null then return null; end if;
  if length(v) > 25 or v !~ '^\+?[0-9][0-9 .()-]*$' or length(regexp_replace(v, '[^0-9]', '', 'g')) < 3 then
    raise exception 'Numéro de téléphone invalide (chiffres, espaces, + . - ( ) ; 3 chiffres au moins)' using errcode = '22023';
  end if;
  return v;
end $$;

drop function public.association_member_save(uuid, uuid, text, text, text, timestamptz, text);
create function public.association_member_save(p_id uuid, p_assoc uuid, p_nom text, p_discord text, p_qualite text, p_joined_at timestamptz,
  p_note text, p_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid := p_id; m public.association_members; v_assoc uuid := p_assoc; v_phone text := private.assoc_phone(p_phone);
begin
  if p_id is not null then
    select * into m from public.association_members where id = p_id for update;
    if m.id is null then raise exception 'Membre introuvable' using errcode = 'P0002'; end if;
    v_assoc := m.association_id;
  end if;
  perform private.association_require(v_assoc, 'registre');
  if coalesce(trim(p_nom), '') = '' then raise exception 'Nom du membre obligatoire' using errcode = '22023'; end if;
  if v_phone is null then raise exception 'Numéro de téléphone du membre obligatoire' using errcode = '22023'; end if;
  if nullif(trim(coalesce(p_discord, '')), '') is not null and trim(p_discord) !~ '^[0-9]{5,25}$' then
    raise exception 'Identifiant Discord invalide' using errcode = '22023';
  end if;
  if p_joined_at is null or p_joined_at > now() + interval '5 minutes' then
    raise exception 'Date d''adhésion invalide (pas de date future)' using errcode = '22023';
  end if;
  if p_id is null then
    perform 1 from public.associations where id = v_assoc for update;
    insert into public.association_members(association_id, numero, nom, discord_id, qualite, joined_at, note, phone, created_by_name)
    values (v_assoc, coalesce((select max(numero) from public.association_members where association_id = v_assoc), 0) + 1,
            trim(p_nom), nullif(trim(coalesce(p_discord, '')), ''), coalesce(nullif(trim(coalesce(p_qualite, '')), ''), 'Membre'),
            p_joined_at, nullif(trim(coalesce(p_note, '')), ''), v_phone, private.actor_name())
    returning id into v_id;
    perform private.audit('association_member_add', 'association_members', v_id::text, null, jsonb_build_object('nom', trim(p_nom)), 'associations');
  else
    if m.left_at is not null then raise exception 'Membre sorti : fiche close' using errcode = '22023'; end if;
    update public.association_members set nom = trim(p_nom), discord_id = nullif(trim(coalesce(p_discord, '')), ''),
           qualite = coalesce(nullif(trim(coalesce(p_qualite, '')), ''), 'Membre'), joined_at = p_joined_at, phone = v_phone,
           note = nullif(trim(coalesce(p_note, '')), ''), updated_at = now(), updated_by_name = private.actor_name()
     where id = p_id;
    perform private.audit('association_member_update', 'association_members', p_id::text,
      jsonb_build_object('nom', m.nom, 'qualite', m.qualite, 'joined_at', m.joined_at, 'phone', m.phone),
      jsonb_build_object('nom', trim(p_nom), 'qualite', p_qualite, 'joined_at', p_joined_at, 'phone', v_phone), 'associations');
  end if;
  return v_id;
end $$;

drop function public.association_entry_add(uuid, text, bigint, timestamptz, text, text, uuid, text);
create function public.association_entry_add(p_assoc uuid, p_kind text, p_amount bigint, p_occurred_at timestamptz,
  p_label text, p_counterparty text, p_member uuid, p_note text, p_counterparty_phone text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; m public.association_members; v_who text := nullif(regexp_replace(trim(coalesce(p_counterparty, '')), '\s+', ' ', 'g'), '');
  v_phone text := private.assoc_phone(p_counterparty_phone);
begin
  perform private.association_require(p_assoc, 'compta');
  if p_kind not in ('cotisation', 'don', 'subvention', 'recette', 'depense') then raise exception 'Type d''opération invalide' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant strictement positif requis' using errcode = '22023'; end if;
  if p_occurred_at is null or p_occurred_at > now() + interval '5 minutes' then
    raise exception 'Date et heure de l''opération invalides (pas de date future)' using errcode = '22023';
  end if;
  if coalesce(trim(p_label), '') = '' then raise exception 'Libellé obligatoire' using errcode = '22023'; end if;
  if p_member is not null then
    select * into m from public.association_members where id = p_member and association_id = p_assoc;
    if m.id is null then raise exception 'Membre introuvable dans le registre' using errcode = 'P0002'; end if;
    v_who := coalesce(v_who, m.nom);
    v_phone := coalesce(v_phone, m.phone);
  else
    -- personne non inscrite au registre : identité et téléphone obligatoires
    if v_who is null or v_who !~ '\S+\s+\S+' then
      raise exception 'Personne non inscrite au registre : indiquez son nom et son prénom' using errcode = '22023';
    end if;
    if length(v_who) > 120 then raise exception 'Nom et prénom : 120 caractères au plus' using errcode = '22023'; end if;
    if v_phone is null then
      raise exception 'Personne non inscrite au registre : son numéro de téléphone est obligatoire' using errcode = '22023';
    end if;
  end if;
  insert into public.association_entries(association_id, ref, kind, amount, occurred_at, label, counterparty, counterparty_phone, member_id, note,
    created_by, created_by_name)
  values (p_assoc, private.new_ref('AO'), p_kind, p_amount, p_occurred_at, trim(p_label), v_who, v_phone, p_member,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('association_entry_add', 'association_entries', v_id::text, null,
    jsonb_build_object('kind', p_kind, 'amount', p_amount, 'occurred_at', p_occurred_at), 'associations');
  return v_id;
end $$;

revoke all on function public.association_member_save(uuid, uuid, text, text, text, timestamptz, text, text),
  public.association_entry_add(uuid, text, bigint, timestamptz, text, text, uuid, text, text) from public, anon;
grant execute on function public.association_member_save(uuid, uuid, text, text, text, timestamptz, text, text),
  public.association_entry_add(uuid, text, bigint, timestamptz, text, text, uuid, text, text) to authenticated;

-- « Voir en tant que » : les associations et les personnes de leur bureau.
create or replace function public.view_as_targets()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := auth.uid();
begin
  perform private.require_perm('admin.view_as');
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', coalesce(p.rp_name, p.discord_username, 'Compte sans nom'), 'discord', p.discord_username,
        'avatar_url', p.avatar_url, 'status', p.status, 'grade', g.name, 'service', s.name,
        'companies', (select coalesce(jsonb_agg(distinct c.name), '[]') from public.company_access a join public.companies c on c.id = a.company_id
                      where a.discord_id = p.discord_id and not a.suspended and a.revoked_at is null
                        and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now())),
        'budget', (select coalesce(jsonb_agg(distinct b.name), '[]') from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
                   where m.discord_id = p.discord_id and m.revoked_at is null and b.active),
        'associations', (select coalesce(jsonb_agg(distinct asso.name), '[]') from public.association_access x join public.associations asso on asso.id = x.association_id
                   where x.discord_id = p.discord_id and x.revoked_at is null and asso.status <> 'dissoute'),
        'allowed', p.id <> v_me and not exists (select 1 from public.user_permissions up where up.user_id = p.id and up.permission_code = 'admin.view_as'))
        order by coalesce(p.rp_name, p.discord_username))
      from public.profiles p
      left join public.grades g on g.id = p.grade_id
      left join public.services s on s.id = p.service_id), '[]'),
    'companies', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'code', c.code, 'members', (
        select coalesce(jsonb_agg(jsonb_build_object('discord_id', a.discord_id, 'role', a.role, 'profile_id', p.id,
          'name', coalesce(p.rp_name, l.rp_name, p.discord_username, a.discord_id)) order by a.role, coalesce(p.rp_name, l.rp_name)), '[]')
        from public.company_access a
        left join public.profiles p on p.discord_id = a.discord_id
        left join public.company_leaders l on l.id = a.leader_id
        where a.company_id = c.id and not a.suspended and a.revoked_at is null
          and a.valid_from <= now() and (a.valid_until is null or a.valid_until > now()))) order by c.name)
      from public.companies c where c.active), '[]'),
    'services', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'kind', b.kind, 'members', (
        select coalesce(jsonb_agg(jsonb_build_object('discord_id', m.discord_id, 'role', m.role, 'profile_id', p.id,
          'name', coalesce(p.rp_name, m.name)) order by m.role desc, m.name), '[]')
        from public.budget_account_members m left join public.profiles p on p.discord_id = m.discord_id
        where m.account_id = b.id and m.revoked_at is null)) order by b.sort_order, b.name)
      from public.budget_accounts b where b.active), '[]'),
    'associations', coalesce((
      select jsonb_agg(jsonb_build_object('id', asso.id, 'name', asso.name, 'code', asso.code, 'members', (
        select coalesce(jsonb_agg(jsonb_build_object('discord_id', x.discord_id, 'role', x.role, 'profile_id', p.id,
          'name', coalesce(p.rp_name, x.rp_name, p.discord_username)) order by array_position(array['president', 'tresorier', 'secretaire', 'membre'], x.role), x.rp_name), '[]')
        from public.association_access x left join public.profiles p on p.discord_id = x.discord_id
        where x.association_id = asso.id and x.revoked_at is null)) order by asso.name)
      from public.associations asso where asso.status <> 'dissoute'), '[]'));
end $$;
