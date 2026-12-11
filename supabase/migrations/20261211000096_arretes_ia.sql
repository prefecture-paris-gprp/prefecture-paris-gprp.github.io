-- =============================================================================
-- 0096 — Rédaction d'arrêtés assistée par Gemini.
--  * Contexte de rédaction (univers RP, institutions, signataires, usages)
--    modifiable par les rédacteurs (citizens.publish) et transmis à l'IA.
--  * Journal des demandes : 30 rédactions par heure et par personne au plus.
--  * arrete_ai_begin() est appelée par l'Edge Function arrete-ai avec le jeton
--    de la personne : droits vérifiés, demande journalisée, contexte et
--    derniers arrêtés publiés (exemples de style) renvoyés.
-- =============================================================================

create table public.arrete_ai_config (
  id boolean primary key default true check (id),
  context text not null default '' check (length(context) <= 8000),
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.arrete_ai_config enable row level security;
revoke all on public.arrete_ai_config from anon, authenticated;

insert into public.arrete_ai_config(context) values (
'Univers : serveur de jeu de rôle (RP) se déroulant à Paris et dans le Grand Paris. Les arrêtés sont fictifs et ne s''appliquent que dans le jeu ; ils sont publiés dans l''espace citoyen de l''intranet de la Préfecture.
Autorité : le Préfet de police (Préfecture de police / Préfecture de Paris). Les arrêtés sont pris « SUR proposition du Secrétaire Général de la Zone de Défense et de Sécurité de Paris » et signés « Pour le préfet de police, Le secrétaire général de la Zone de Défense et de Sécurité de Paris, Mathys MARQUINA ».
Forces et services du jeu : Police nationale, Gendarmerie nationale (GIGN), FIPN, services de secours, Tribunal.
Style : langue administrative française, visas sur des textes réels (Code de la sécurité intérieure, Code général des collectivités territoriales, Code pénal, Code de procédure pénale…), mesures nécessaires et proportionnées, durée limitée, articles finaux « Sanctions », « Exécution » et « Publicité et voies de recours » (tribunal administratif de Paris).')
on conflict (id) do nothing;

create table public.arrete_ai_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index arrete_ai_log_user_idx on public.arrete_ai_log(user_id, at desc);
alter table public.arrete_ai_log enable row level security;
revoke all on public.arrete_ai_log from anon, authenticated;

create or replace function public.arrete_ai_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('citizens.publish');
  return (select jsonb_build_object('context', c.context, 'updatedAt', c.updated_at,
    'used', (select count(*) from public.arrete_ai_log l where l.user_id = auth.uid() and l.at > now() - interval '1 hour'), 'limit', 30)
    from public.arrete_ai_config c);
end $$;

create or replace function public.arrete_ai_set_context(p_context text)
returns void language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  perform private.require_perm('citizens.publish');
  if length(coalesce(p_context, '')) > 8000 then raise exception 'Contexte : 8 000 caractères au plus' using errcode = '22023'; end if;
  select context into old from public.arrete_ai_config;
  update public.arrete_ai_config set context = coalesce(trim(p_context), ''), updated_by = auth.uid(), updated_at = now();
  perform private.audit('arrete_ai_context', 'arrete_ai_config', 'true', jsonb_build_object('context', old), jsonb_build_object('context', trim(p_context)), 'citoyens');
end $$;

create or replace function public.arrete_ai_begin()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_used int;
begin
  perform private.require_perm('citizens.publish');
  perform pg_advisory_xact_lock(hashtext('arrete_ai_' || auth.uid()::text));
  select count(*) into v_used from public.arrete_ai_log where user_id = auth.uid() and at > now() - interval '1 hour';
  if v_used >= 30 then raise exception 'Limite atteinte : 30 rédactions par heure. Réessayez plus tard.' using errcode = '54000'; end if;
  insert into public.arrete_ai_log(user_id) values (auth.uid());
  delete from public.arrete_ai_log where at < now() - interval '30 days';
  return jsonb_build_object(
    'context', (select context from public.arrete_ai_config),
    'today', to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    'examples', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('numero', p.ref, 'portant', p.title, 'visas', left(coalesce(p.model ->> 'visas', ''), 3000), 'dispositif', left(p.body, 6000)) x
      from public.citizen_posts p where p.kind = 'arrete' and p.status in ('publie', 'abroge') and p.model is not null
      order by p.published_at desc limit 2) e), '[]'::jsonb));
end $$;

revoke all on function public.arrete_ai_settings(), public.arrete_ai_set_context(text), public.arrete_ai_begin() from public;
grant execute on function public.arrete_ai_settings(), public.arrete_ai_set_context(text), public.arrete_ai_begin() to authenticated;
