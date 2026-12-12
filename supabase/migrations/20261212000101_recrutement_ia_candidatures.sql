-- =============================================================================
-- 0101 — Aide au recrutement par l'IA : analyse d'une candidature.
--  recrutement_ai_candidature(id) est appelée par l'Edge Function
--  recrutement-ai (mode « candidature ») avec le jeton de la personne :
--  droit « rh.recruit », même limite que la rédaction des fiches (30 par
--  heure), et renvoie uniquement les éléments RP utiles (poste, motivation,
--  expérience, disponibilités, âge du personnage, notes internes) — jamais
--  l'identifiant Discord ni le téléphone.
-- =============================================================================

create or replace function public.recrutement_ai_candidature(p_app uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_used int; a public.applications; o public.job_openings;
begin
  perform private.require_perm('rh.recruit');
  select * into a from public.applications where id = p_app;
  if a.id is null then raise exception 'Candidature introuvable' using errcode = 'P0002'; end if;
  perform pg_advisory_xact_lock(hashtext('recrutement_ai_' || auth.uid()::text));
  select count(*) into v_used from public.recrutement_ai_log where user_id = auth.uid() and at > now() - interval '1 hour';
  if v_used >= 30 then raise exception 'Limite atteinte : 30 demandes à l''IA par heure. Réessayez plus tard.' using errcode = '54000'; end if;
  insert into public.recrutement_ai_log(user_id) values (auth.uid());
  select * into o from public.job_openings where id = a.opening_id;
  return jsonb_build_object(
    'today', to_char(now() at time zone 'Europe/Paris', 'YYYY-MM-DD'),
    'poste', case when o.id is null then null else jsonb_build_object('titre', o.title, 'description', coalesce(o.description, ''),
      'service', (select s.name from public.services s where s.id = o.service_id)) end,
    'candidat', jsonb_build_object('prenom', initcap(split_part(a.first_name, ',', 1)),
      'age', case when a.birth_date is not null then extract(year from age(a.birth_date))::int end,
      'motivation', a.motivation, 'experience', coalesce(a.experience, ''), 'disponibilites', coalesce(a.availability, ''),
      'statut', a.status, 'deposee', to_char(a.created_at at time zone 'Europe/Paris', 'YYYY-MM-DD')),
    'notes', coalesce((select jsonb_agg(left(n.body, 800) order by n.created_at) from public.application_notes n where n.application_id = a.id), '[]'::jsonb));
end $$;

revoke all on function public.recrutement_ai_candidature(uuid) from public;
grant execute on function public.recrutement_ai_candidature(uuid) to authenticated;
