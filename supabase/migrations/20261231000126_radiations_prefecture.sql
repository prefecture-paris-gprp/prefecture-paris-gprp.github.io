-- =============================================================================
-- 0126 — Radiations créées par la Préfecture (au nom de la Préfecture ou d'un
-- service), avec possibilité de les valider directement (type, « tout personnage »).
-- =============================================================================
create or replace function public.radiation_create(p_account uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_type text := p ->> 'type'; v_name text := left(trim(coalesce(p ->> 'target_name', '')), 120);
  v_discord text := trim(coalesce(p ->> 'target_discord_id', '')); v_reasons text := trim(coalesce(p ->> 'reasons', '')); v_ref text; v_service text;
  v_manage boolean := private.has_perm('radiations.manage');
  v_direct boolean := v_manage and coalesce((p ->> 'direct')::boolean, false);
  v_all boolean := v_manage and coalesce((p ->> 'all_characters')::boolean, false);
begin
  if not (private.radiation_can_request(p_account) or (v_manage and exists (select 1 from public.budget_accounts where id = p_account and active))) then
    raise exception 'Permission refusée' using errcode = '42501';
  end if;
  if length(v_name) < 2 then raise exception 'Nom de la personne obligatoire' using errcode = '22023'; end if;
  if v_discord !~ '^[0-9]{5,25}$' then raise exception 'ID Discord invalide (chiffres uniquement)' using errcode = '22023'; end if;
  if v_type is null or v_type not in ('totale', 'fpe', 'secours', 'force_ordre') then raise exception 'Type de radiation invalide' using errcode = '22023'; end if;
  if length(v_reasons) < 3 then raise exception 'Motifs obligatoires' using errcode = '22023'; end if;
  if length(v_reasons) > 8000 then raise exception 'Motifs trop longs' using errcode = '22023'; end if;
  v_ref := private.new_ref('RAD');
  insert into public.radiation_requests(ref, account_id, target_name, target_discord_id, requested_type, type, all_characters, reasons, links, created_by, created_by_name,
    status, decided_at, decided_by_name)
  values (v_ref, p_account, v_name, v_discord, v_type, v_type, v_all, v_reasons, private.radiation_links(p -> 'links'), auth.uid(), private.actor_name(),
    case when v_direct then 'validee' else 'en_attente' end, case when v_direct then now() end, case when v_direct then private.actor_name() end)
  returning id into v_id;
  select name into v_service from public.budget_accounts where id = p_account;
  if v_direct then
    perform private.radiation_sys(v_id, 'Radiation saisie et validée par la Préfecture : ' || private.radiation_type_label(v_type)
      || case when v_all then ' — tout personnage' else '' end);
  end if;
  perform private.audit('radiation_create', 'radiation_requests', v_id::text, null,
    jsonb_build_object('ref', v_ref, 'service', v_service, 'type', v_type, 'discord', v_discord, 'validee', v_direct, 'tout_personnage', v_all), 'radiations');
  if not v_direct then
    perform private.notify_perm('radiations.manage', 'radiations', 'Demande de radiation ' || v_ref || ' — ' || v_service,
      private.radiation_type_label(v_type) || ' : ' || v_name || ' (' || v_discord || ')', '/radiations/' || v_id, 'normal', 'radiation_requests', v_id::text, 'rad-new-' || v_id);
  end if;
  return v_id;
end $$;
