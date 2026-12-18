-- Pièces jointes des autorisations : rattachées au message avec lequel elles ont été envoyées.
alter table public.licence_files add column if not exists message_id uuid references public.licence_messages(id) on delete set null;

-- licence_message_add insère le message puis ses fichiers dans la même transaction (même now()).
update public.licence_files f set message_id = m.id
  from public.licence_messages m
 where f.message_id is null and m.request_id = f.request_id and m.created_at = f.created_at;

create or replace function public.licence_message_add(p_id uuid, p_body text, p_files jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.licence_requests; v_admin boolean := private.has_perm('licences.manage'); v_msg uuid;
begin
  select * into r from public.licence_requests where id = p_id;
  if r.id is null or not private.can_read_licence(p_id) then raise exception 'Demande introuvable' using errcode = 'P0002'; end if;
  if r.status in ('refusee', 'retiree') then raise exception 'Demande close' using errcode = '22023'; end if;
  insert into public.licence_messages(request_id, author_name, from_admin, body) values (p_id, private.actor_name(), v_admin, trim(p_body))
  returning id into v_msg;
  perform private.licence_attach(p_id, p_files);
  if p_files is not null and jsonb_typeof(p_files) = 'array' then
    update public.licence_files set message_id = v_msg
     where request_id = p_id and message_id is null and path in (select x ->> 'path' from jsonb_array_elements(p_files) x);
  end if;
  if v_admin then
    if r.requester_profile is not null then perform private.notify(r.requester_profile, 'licences', 'Message sur votre demande ' || r.ref, null, '/autorisations/' || p_id); end if;
  else
    update public.licence_requests set status = case when status = 'complement' then 'instruction' else status end, updated_at = now() where id = p_id;
    perform private.notify_perm('licences.manage', 'licences', 'Réponse sur la demande ' || r.ref, null, '/autorisations/' || p_id);
  end if;
end $$;
