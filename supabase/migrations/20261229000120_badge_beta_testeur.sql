-- =============================================================================
-- 0120 — Badge « Bêta-testeur » sur les comptes.
-- Accordé ou retiré par un administrateur des comptes (admin.users), avec
-- motif facultatif, tracé (historique du compte + audit) et notifié.
-- Le badge s'affiche sur la pastille de profil et dans la liste des comptes.
-- =============================================================================

alter table public.profiles
  add column beta_tester_at timestamptz,
  add column beta_tester_by_name text;

create or replace function public.admin_set_beta_tester(p_user uuid, p_on boolean, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_old timestamptz; v_found boolean;
begin
  perform private.require_perm('admin.users');
  if p_on is null then raise exception 'Choix invalide' using errcode = '22023'; end if;
  if length(p_reason) > 500 then raise exception 'Motif trop long' using errcode = '22023'; end if;
  select beta_tester_at, true into v_old, v_found from public.profiles where id = p_user for update;
  if v_found is null then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  if (v_old is not null) = p_on then return; end if;
  update public.profiles set beta_tester_at = case when p_on then now() end, beta_tester_by_name = case when p_on then private.actor_name() end
  where id = p_user;
  perform private.audit(case when p_on then 'beta_tester_grant' else 'beta_tester_revoke' end, 'profiles', p_user::text,
    jsonb_build_object('beta_tester', v_old is not null), jsonb_build_object('beta_tester', p_on), 'admin', nullif(trim(coalesce(p_reason, '')), ''));
  if p_on then
    perform private.notify(p_user, 'compte', 'Vous êtes bêta-testeur du site', 'Merci de votre aide : vous pourrez découvrir certaines nouveautés en avant-première.', '/', 'normal');
  end if;
end $$;

revoke all on function public.admin_set_beta_tester(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_beta_tester(uuid, boolean, text) to authenticated;
