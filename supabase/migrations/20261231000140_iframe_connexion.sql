-- =============================================================================
-- 0140 — Site affiché dans une iframe : connexion Discord par une fenêtre à part.
-- Discord refuse d'être affiché dans une iframe, et le navigateur sépare le
-- stockage de l'iframe de celui de la fenêtre. La fenêtre de connexion dépose
-- le code de retour (inutilisable seul : il faut le vérificateur PKCE, gardé
-- dans l'iframe) sous un identifiant aléatoire ; l'iframe le reprend une fois.
-- =============================================================================
create table public.auth_relay (
  nonce text primary key check (nonce ~ '^[0-9a-f]{32,64}$'),
  code text not null check (length(code) between 8 and 512),
  created_at timestamptz not null default now()
);
alter table public.auth_relay enable row level security;  -- aucun accès direct
revoke all on public.auth_relay from anon, authenticated;

create or replace function public.auth_relay_put(p_nonce text, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.auth_relay where created_at < now() - interval '5 minutes';
  insert into public.auth_relay(nonce, code) values (p_nonce, p_code) on conflict (nonce) do nothing;
end $$;

create or replace function public.auth_relay_take(p_nonce text) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  delete from public.auth_relay where nonce = p_nonce and created_at > now() - interval '5 minutes' returning code into v;
  return v;
end $$;
revoke all on function public.auth_relay_put(text, text), public.auth_relay_take(text) from public;
grant execute on function public.auth_relay_put(text, text), public.auth_relay_take(text) to anon, authenticated;
