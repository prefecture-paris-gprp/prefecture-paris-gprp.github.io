-- =============================================================================
-- 0133 — Identité des comptes approuvés par rôle Discord.
-- À sa première arrivée, la personne approuvée par son rôle Discord indique son
-- prénom, son nom et son grade (dans son service). Le grade accompagne son nom
-- sur les dépôts de permis.
-- =============================================================================
alter table public.profiles add column if not exists external_grade text check (external_grade is null or length(external_grade) <= 80);

create or replace function public.role_identity_save(p_first_name text, p_last_name text, p_grade text) returns void language plpgsql security definer set search_path = '' as $$
declare p public.profiles; v_first text := trim(coalesce(p_first_name, '')); v_last text := trim(coalesce(p_last_name, '')); v_grade text := trim(coalesce(p_grade, ''));
begin
  select * into p from public.profiles where id = auth.uid() for update;
  if p.id is null or p.status <> 'approved' or not p.approved_by_role then raise exception 'Réservé aux comptes approuvés par leur rôle Discord' using errcode = '42501'; end if;
  if length(v_first) < 1 or length(v_last) < 1 then raise exception 'Prénom et nom obligatoires' using errcode = '22023'; end if;
  if length(v_first) > 80 or length(v_last) > 80 then raise exception 'Nom trop long' using errcode = '22023'; end if;
  if length(v_grade) < 2 then raise exception 'Grade obligatoire' using errcode = '22023'; end if;
  if length(v_grade) > 80 then raise exception 'Grade trop long' using errcode = '22023'; end if;
  update public.profiles set first_name = v_first, last_name = v_last, rp_name = initcap(v_first) || ' ' || upper(v_last), external_grade = v_grade where id = p.id;
  insert into public.access_events(user_id, action, details, actor_id)
  values (p.id, 'assignment_changed', jsonb_build_object('identite', jsonb_build_object('prenom', v_first, 'nom', v_last, 'grade', v_grade)), p.id);
end $$;

revoke all on function public.role_identity_save(text, text, text) from public, anon;
grant execute on function public.role_identity_save(text, text, text) to authenticated;

-- Déclaration du dépôt.
create or replace function public.permis_depot_create(p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_motif text := p ->> 'motif'; v_name text := private.permis_txt(p ->> 'holder_name', 120);
  v_facts text := private.permis_txt(p ->> 'facts', 4000); v_inf text := coalesce(nullif(p ->> 'infraction', ''), 'autre'); v_photo text := nullif(p ->> 'photo_path', '');
  v_ref text;
begin
  if not private.permis_depot_allowed(auth.uid()) then raise exception 'Permission refusée' using errcode = '42501'; end if;
  if v_motif is null or v_motif not in ('trouve', 'retention') then raise exception 'Motif du dépôt obligatoire (permis trouvé ou rétention)' using errcode = '22023'; end if;
  if v_name is null or length(v_name) < 2 then raise exception 'Nom inscrit sur le permis obligatoire' using errcode = '22023'; end if;
  if v_motif = 'retention' then
    if v_facts is null or length(v_facts) < 3 then raise exception 'Indiquez le motif de la rétention' using errcode = '22023'; end if;
    if v_inf not in ('alcool', 'stupefiants', 'exces_vitesse', 'refus_obtemperer', 'delit_fuite', 'conduite_dangereuse', 'telephone', 'autre') then
      raise exception 'Infraction invalide' using errcode = '22023';
    end if;
  else
    v_inf := 'autre';
    v_facts := coalesce(v_facts, 'Permis trouvé');
  end if;
  if v_photo is not null and v_photo !~ '^[0-9a-f-]{36}\.jpg$' then raise exception 'Photo invalide' using errcode = '22023'; end if;
  v_ref := private.new_ref('PC');
  insert into public.permis_retentions(ref, origin, depot_motif, holder_name, permit_number, photo_path, retained_at, place, service, officer,
    infraction, facts, created_by, created_by_name)
  values (v_ref, 'boite', v_motif, v_name, private.permis_txt(p ->> 'permit_number', 40), v_photo, now(), private.permis_txt(p ->> 'place', 200),
    coalesce(private.permis_txt(p ->> 'service', 120), (select nullif(company_name, '') from public.profiles where id = auth.uid())),
    (select coalesce(nullif(external_grade, '') || ' ', '') || coalesce(rp_name, discord_username) from public.profiles where id = auth.uid()), v_inf, v_facts, auth.uid(), private.actor_name())
  returning id into v_id;
  perform private.audit('permis_depot_create', 'permis_retentions', v_id::text, null, jsonb_build_object('titulaire', v_name, 'motif', v_motif), 'permis');
  perform private.notify_perm('permis.decide', 'permis', 'Permis déposé dans la boîte aux lettres — ' || v_ref,
    case v_motif when 'trouve' then 'Permis trouvé' else 'Rétention' end || ' : ' || v_name || ' (déposé par ' || coalesce(private.actor_name(), '?') || ')',
    '/permis', 'normal', 'permis_retentions', v_id::text, 'permis-depot-' || v_id);
  return v_id;
end $$;

