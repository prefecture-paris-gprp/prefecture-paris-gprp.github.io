-- =============================================================================
-- 0131 — Journal de la lecture des rôles Discord (diagnostic).
-- Une ligne par tentative : côté site (jeton Discord reçu ou non à la connexion)
-- et côté fonction discord-roles (réponse de Discord, nombre de rôles). Aucun
-- jeton n'est enregistré. Lisible par admin.settings.
-- =============================================================================
create table public.discord_roles_log (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(id),
  at timestamptz not null default now(),
  source text not null check (source in ('site', 'fonction')),
  outcome text not null check (length(outcome) <= 300),
  detail text check (detail is null or length(detail) <= 1000)
);
create index discord_roles_log_at on public.discord_roles_log(at desc);
alter table public.discord_roles_log enable row level security;
create policy discord_roles_log_read on public.discord_roles_log for select to authenticated using (private.has_any_perm(array['admin.settings', 'admin.users']));
grant select on public.discord_roles_log to authenticated;

-- Côté site : constat fait à la connexion (ex. aucun jeton Discord reçu).
create or replace function public.discord_roles_client_note(p_outcome text, p_detail text default null) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return; end if;
  -- Au plus une note par minute et par compte.
  if exists (select 1 from public.discord_roles_log where user_id = auth.uid() and source = 'site' and at > now() - interval '1 minute') then return; end if;
  insert into public.discord_roles_log(user_id, source, outcome, detail) values (auth.uid(), 'site', left(coalesce(p_outcome, '?'), 300), left(p_detail, 1000));
end $$;

-- Côté fonction (clé de service).
create or replace function public.discord_roles_log_add(p_user uuid, p_outcome text, p_detail text default null) returns void language sql security definer set search_path = '' as $$
  insert into public.discord_roles_log(user_id, source, outcome, detail) values (p_user, 'fonction', left(coalesce(p_outcome, '?'), 300), left(p_detail, 1000))
$$;

revoke all on function public.discord_roles_client_note(text, text), public.discord_roles_log_add(uuid, text, text) from public, anon;
grant execute on function public.discord_roles_client_note(text, text) to authenticated;
revoke all on function public.discord_roles_log_add(uuid, text, text) from authenticated;
grant execute on function public.discord_roles_log_add(uuid, text, text) to service_role;
