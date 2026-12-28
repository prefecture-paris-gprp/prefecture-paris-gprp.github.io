-- =============================================================================
-- 0135 — Suspensions de permis en cours, visibles par les forces de l'ordre.
-- Toute personne autorisée à déposer des permis (rôles Discord des forces de
-- l'ordre) voit les suspensions en cours et leur motif ; les suspensions finies,
-- levées ou annulées ne sont pas listées. L'auteur d'un dépôt continue de voir
-- tous ses dépôts (y compris annulés ou finis) dans « Mes dépôts ».
-- Seules les informations utiles au contrôle sont données (pas de photo, de
-- téléphone, de date de naissance ni de casier).
-- =============================================================================
create or replace function public.permis_suspensions_en_cours()
returns table (id uuid, ref text, holder_name text, permit_number text, infraction text, motif text, suspension_start timestamptz, suspension_end timestamptz, service text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.permis_depot_allowed(auth.uid()) or private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide'])) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return query
    select r.id, r.ref, r.holder_name, r.permit_number, r.infraction, r.decision_reasons, r.suspension_start, r.suspension_end, r.service
    from public.permis_retentions r
    where r.status = 'traitee' and r.decision = 'suspension' and r.lifted_at is null and r.suspension_end > now()
    order by r.suspension_end;
end $$;
revoke all on function public.permis_suspensions_en_cours() from public, anon;
grant execute on function public.permis_suspensions_en_cours() to authenticated;
