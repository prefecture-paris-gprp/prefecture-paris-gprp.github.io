-- =============================================================================
-- 0081 — Assistant : suivi des réponses (IA ou réponses automatiques) et des
-- erreurs de l'IA, visible dans l'Espace chatbot (Réglages) pour diagnostiquer.
-- Aucune donnée de conversation n'y est copiée.
-- =============================================================================
create table if not exists public.chat_bot_log (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  source text not null check (source in ('ia', 'faq')),
  error text
);
alter table public.chat_bot_log enable row level security;
revoke all on public.chat_bot_log from anon, authenticated;

drop function if exists public.chat_bot_post(uuid, text);
create or replace function public.chat_bot_post(p_conv uuid, p_body text, p_source text default 'faq', p_error text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.chat_conversations;
begin
  select * into c from public.chat_conversations where id = p_conv;
  if c.id is null or c.status <> 'bot' then return null; end if;
  insert into public.chat_bot_log(source, error) values (case when p_source = 'ia' then 'ia' else 'faq' end, left(p_error, 300));
  delete from public.chat_bot_log where created_at < now() - interval '30 days';
  return private.chat_post(p_conv, 'bot', left(trim(p_body), 3500), true);
end $$;
revoke all on function public.chat_bot_post(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.chat_bot_post(uuid, text, text, text) to service_role;

create or replace function public.chat_bot_status()
returns table(created_at timestamptz, source text, error text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.chat_is_admin() then raise exception 'Permission refusée' using errcode = '42501'; end if;
  return query select l.created_at, l.source, l.error from public.chat_bot_log l order by l.id desc limit 10;
end $$;
revoke all on function public.chat_bot_status() from public, anon;
grant execute on function public.chat_bot_status() to authenticated;
