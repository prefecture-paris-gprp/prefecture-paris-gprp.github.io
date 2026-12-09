-- Services publics : un compte « service public » rattaché à son service (Budget → Accès) est approuvé
-- automatiquement et quitte la liste des comptes en attente. L'approbation ne donne aucun accès Préfecture :
-- private.is_prefecture_staff exige un grade, un service, une permission ou un accès de type « prefecture ».

create or replace function private.service_autoapprove(p_discord text)
returns integer language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  for r in
    select p.id, p.company_name,
           (select b.name from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
             where m.discord_id = p.discord_id and m.revoked_at is null and b.active order by m.created_at limit 1) as service
    from public.profiles p
    where p.discord_id = p_discord and p.status = 'pending' and p.access_kind = 'service'
      and exists (select 1 from public.budget_account_members m join public.budget_accounts b on b.id = m.account_id
                  where m.discord_id = p.discord_id and m.revoked_at is null and b.active)
    for update of p
  loop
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
revoke all on function private.service_autoapprove(text) from public;

-- Rattachement fait après la demande.
create or replace function private.budget_member_autoapprove() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.revoked_at is null then perform private.service_autoapprove(new.discord_id); end if;
  return null;
end $$;
drop trigger if exists budget_member_autoapprove on public.budget_account_members;
create trigger budget_member_autoapprove after insert on public.budget_account_members
  for each row execute function private.budget_member_autoapprove();

-- Rattachement fait avant la demande (le responsable a ajouté la personne avant sa première connexion).
create or replace function private.profile_service_autoapprove() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'pending' and new.access_kind = 'service' and new.discord_id is not null then
    perform private.service_autoapprove(new.discord_id);
  end if;
  return null;
end $$;
drop trigger if exists profile_service_autoapprove on public.profiles;
create trigger profile_service_autoapprove after update of access_kind, requested_at on public.profiles
  for each row when (new.status = 'pending' and new.access_kind = 'service'
    and (old.access_kind is distinct from new.access_kind or old.requested_at is distinct from new.requested_at))
  execute function private.profile_service_autoapprove();

-- Comptes déjà rattachés et encore en attente.
select private.service_autoapprove(d.discord_id)
from (select distinct p.discord_id from public.profiles p
      where p.status = 'pending' and p.access_kind = 'service' and p.discord_id is not null) d;
