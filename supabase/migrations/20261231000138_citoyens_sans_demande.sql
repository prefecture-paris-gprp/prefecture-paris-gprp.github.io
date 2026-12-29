-- =============================================================================
-- 0138 — Citoyens : pas de demande d'accès, carte d'identité obligatoire.
-- Un citoyen n'a pas à demander d'accès : il se connecte avec Discord et
-- utilise l'espace citoyen. Pour écrire à la Préfecture (contact, en son nom)
-- ou déposer une démarche, il doit avoir finalisé son compte avec sa carte
-- d'identité du jeu (lecture automatique ; vérification par un agent si la
-- lecture échoue). Les comptes approuvés (agents, comptes validés) n'y sont
-- pas soumis.
-- =============================================================================
create or replace function private.citizen_can_write(p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_user and status = 'approved')
    or exists (select 1 from public.citizen_identities where profile_id = p_user and status = 'verifie')
$$;
revoke all on function private.citizen_can_write(uuid) from public, anon, authenticated;

-- Contact au nom de soi-même : identité vérifiée exigée.
create or replace function public.contact_send(p_kind text, p_org uuid, p_service uuid, p_subject text, p_body text, p_attachments jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_files jsonb := private.check_attachments(p_attachments); v_id uuid;
begin
  perform private.contact_require_account();
  if p_kind = 'citoyen' and not private.citizen_can_write(auth.uid()) then
    raise exception 'Finalisez votre compte avec votre carte d''identité pour écrire à la Préfecture' using errcode = '42501';
  end if;
  v_id := private.contact_send_base(p_kind, p_org, p_service, p_subject, p_body);
  if v_files <> '[]' then
    update public.contact_messages set attachments = v_files
     where id = (select id from public.contact_messages where thread_id = v_id and author_id = auth.uid() order by created_at desc limit 1);
  end if;
  return v_id;
end $$;

-- Démarches : identité vérifiée exigée pour toutes (suggestions comprises).
create or replace function private.demarche_requester(p_kind text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare i public.citizen_identities;
begin
  perform private.contact_require_account();
  select * into i from public.citizen_identities where profile_id = auth.uid();
  if i.status = 'verifie' then
    return trim(split_part(i.first_name, ',', 1)) || ' ' || i.last_name;
  end if;
  if not private.citizen_can_write(auth.uid()) then
    raise exception 'Finalisez votre compte (carte d''identité vérifiée) pour déposer une démarche' using errcode = '42501';
  end if;
  return private.contact_person_name(auth.uid());
end $$;
