-- =============================================================================
-- 0098 — Rédaction des fiches de poste (recrutement) assistée par Gemini.
--  * recrutement_ai_begin(service) est appelée par l'Edge Function
--    recrutement-ai avec le jeton de la personne : droit « rh.recruit »
--    vérifié, demande journalisée (30 par heure et par personne au plus),
--    organisation (services, grades) et fiches existantes renvoyées.
-- =============================================================================

create table public.recrutement_ai_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index recrutement_ai_log_user_idx on public.recrutement_ai_log(user_id, at desc);
alter table public.recrutement_ai_log enable row level security;
revoke all on public.recrutement_ai_log from anon, authenticated;

create or replace function public.recrutement_ai_begin(p_service uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_used int;
begin
  perform private.require_perm('rh.recruit');
  perform pg_advisory_xact_lock(hashtext('recrutement_ai_' || auth.uid()::text));
  select count(*) into v_used from public.recrutement_ai_log where user_id = auth.uid() and at > now() - interval '1 hour';
  if v_used >= 30 then raise exception 'Limite atteinte : 30 rédactions par heure. Réessayez plus tard.' using errcode = '54000'; end if;
  insert into public.recrutement_ai_log(user_id) values (auth.uid());
  delete from public.recrutement_ai_log where at < now() - interval '30 days';
  return jsonb_build_object(
    'today', to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    'service', (select jsonb_build_object('name', s.name, 'description', coalesce(s.description, '')) from public.services s where s.id = p_service),
    'services', coalesce((select jsonb_agg(s.name order by s.sort_order) from public.services s where s.removed_at is null and s.active), '[]'::jsonb),
    'grades', coalesce((select jsonb_agg(g.name order by g.r desc) from (select name, max(rank) r from public.grades
      where removed_at is null and active and (p_service is null or service_id is null or service_id = p_service) group by name) g), '[]'::jsonb),
    'examples', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('title', o.title, 'description', left(o.description, 2500)) x
      from public.job_openings o where o.description is not null and length(o.description) > 80
      order by o.created_at desc limit 2) e), '[]'::jsonb));
end $$;

revoke all on function public.recrutement_ai_begin(uuid) from public;
grant execute on function public.recrutement_ai_begin(uuid) to authenticated;
