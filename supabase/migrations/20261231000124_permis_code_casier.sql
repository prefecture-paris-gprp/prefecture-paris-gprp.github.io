-- 0124 — Code du casier des permis retenus, affiché sur la page Permis de conduire
-- aux seuls comptes habilités. La valeur n'est jamais dans le code (dépôt public) :
-- elle est saisie dans le site par un compte qui traite les rétentions.

create or replace function public.permis_casier_code() returns text language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide']) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  return nullif(private.setting('permis.casier') ->> 'code', '');
end $$;

create or replace function public.permis_casier_code_save(p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare v text := nullif(trim(coalesce(p_code, '')), '');
begin
  perform private.require_perm('permis.decide');
  if length(v) > 40 then raise exception 'Code trop long' using errcode = '22023'; end if;
  insert into public.settings_versions(key, version, value, reason, created_by)
  select 'permis.casier', coalesce(max(version), 0) + 1, jsonb_build_object('code', coalesce(v, '')), 'Code du casier des permis', auth.uid()
  from public.settings_versions where key = 'permis.casier';
  -- Le code lui-même n'est pas recopié dans le journal d'audit.
  perform private.audit('permis_casier_code_save', 'settings', 'permis.casier', null, jsonb_build_object('defini', v is not null), 'permis');
end $$;

revoke all on function public.permis_casier_code(), public.permis_casier_code_save(text) from public, anon;
grant execute on function public.permis_casier_code(), public.permis_casier_code_save(text) to authenticated;
