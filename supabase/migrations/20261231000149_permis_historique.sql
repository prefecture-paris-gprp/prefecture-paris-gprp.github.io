-- Historique par personne des rétentions et suspensions de permis, consultable par les
-- forces de l'ordre autorisées (rôles des rétentions) et les habilités Préfecture.
-- Recherche obligatoire (2 caractères minimum) : pas de liste complète du fichier.
create or replace function public.permis_historique(p_query text)
returns table(id uuid, ref text, holder_name text, holder_birth date, permit_number text, infraction text, facts text,
  retained_at timestamptz, place text, service text, officer text, status text, decision text, suspension_amount int, suspension_unit text,
  suspension_start timestamptz, suspension_end timestamptz, decision_reasons text, decided_at timestamptz, lifted_at timestamptz, lift_reason text,
  origin text, depot_motif text)
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := lower(trim(coalesce(p_query, ''))); v_n text := upper(regexp_replace(coalesce(p_query, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if not (private.permis_depot_allowed(auth.uid()) or private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide'])) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  if length(v_q) < 2 then raise exception 'Saisissez au moins 2 caractères' using errcode = '22023'; end if;
  return query
    select r.id, r.ref, r.holder_name, r.holder_birth, r.permit_number, r.infraction,
      case when r.origin = 'boite' and r.depot_motif = 'trouve' then null else r.facts end,
      r.retained_at, r.place, r.service, r.officer, r.status, r.decision, r.suspension_amount, r.suspension_unit,
      r.suspension_start, r.suspension_end, r.decision_reasons, r.decided_at, r.lifted_at, r.lift_reason, r.origin, r.depot_motif
    from public.permis_retentions r
    where not (r.origin = 'boite' and r.depot_motif = 'trouve')
      and (lower(r.holder_name) like '%' || v_q || '%'
        or (length(v_n) >= 3 and upper(regexp_replace(coalesce(r.permit_number, ''), '[^A-Za-z0-9]', '', 'g')) like '%' || v_n || '%')
        or lower(r.ref) = v_q)
    order by lower(trim(r.holder_name)), r.retained_at desc
    limit 300;
end $$;
revoke all on function public.permis_historique(text) from public, anon;
grant execute on function public.permis_historique(text) to authenticated;
