-- 0097 — Un compte connecté qui n'a pas envoyé le formulaire de demande d'accès
-- n'est pas « en attente de validation » : il ne compte plus dans les tâches
-- (« Comptes en attente de validation ») ; il reste visible dans Comptes avec le
-- filtre « Formulaire non rempli ».
CREATE OR REPLACE FUNCTION public.my_todo()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_agent uuid := private.my_agent_id(); items jsonb := '[]'::jsonb; n int;
begin
  if auth.uid() is null then return items; end if;
    -- Contrats à signer, entretiens à lire, habilitations qui expirent (soi-même).
      if v_agent is not null then
          select count(*) into n from public.contracts where agent_id = v_agent and status = 'a_signer';
              if n > 0 then items := items || jsonb_build_object('cle', 'contrats', 'libelle', 'Contrat à signer', 'nombre', n, 'lien', '/mes-contrats', 'priorite', 'haute'); end if;
                  select count(*) into n from public.evaluations where agent_id = v_agent and status = 'partagee';
                      if n > 0 then items := items || jsonb_build_object('cle', 'entretien', 'libelle', 'Compte rendu d’entretien à lire et signer', 'nombre', n, 'lien', '/mon-espace', 'priorite', 'normale'); end if;
                          select count(*) into n from public.agent_trainings where agent_id = v_agent and revoked_at is null and expires_on between current_date and current_date + 30;
                              if n > 0 then items := items || jsonb_build_object('cle', 'mes_habilitations', 'libelle', 'Habilitation qui expire bientôt', 'nombre', n, 'lien', '/mon-espace', 'priorite', 'haute'); end if;
                                end if;
                                  select count(*) into n from public.tasks t where t.status in ('a_faire', 'en_cours') and (t.assignee_profile = auth.uid() or (t.assignee_service is not null and t.assignee_service = private.agent_service(v_agent)));
                                    if n > 0 then items := items || jsonb_build_object('cle', 'taches', 'libelle', 'Tâches à faire', 'nombre', n, 'lien', '/taches', 'priorite', 'normale'); end if;
                                      if private.has_perm('rh.countersign') then
                                          select count(*) into n from public.contracts where status = 'signe_agent';
                                              if n > 0 then items := items || jsonb_build_object('cle', 'contre', 'libelle', 'Contrats à contre-signer', 'nombre', n, 'lien', '/rh/contrats', 'priorite', 'haute'); end if;
                                                end if;
                                                  if private.has_perm('admin.users') then
                                                      select count(*) into n from public.profiles where status = 'pending' and coalesce(access_kind, 'prefecture') = 'prefecture' and requested_at is not null;
                                                          if n > 0 then items := items || jsonb_build_object('cle', 'comptes', 'libelle', 'Comptes en attente de validation', 'nombre', n, 'lien', '/admin/comptes', 'priorite', 'normale'); end if;
                                                            end if;
                                                              if private.has_perm('finance.declarations') then
                                                                  select count(*) into n from public.tax_declarations where status = 'submitted';
                                                                      if n > 0 then items := items || jsonb_build_object('cle', 'declarations', 'libelle', 'Déclarations à traiter', 'nombre', n, 'lien', '/fiscalite/declarations', 'priorite', 'normale'); end if;
                                                                        end if;
                                                                          if private.has_perm('budget.decide') then
                                                                              select count(*) into n from public.budget_requests where status = 'recue';
                                                                                  if n > 0 then items := items || jsonb_build_object('cle', 'demandes', 'libelle', 'Demandes de moyens à traiter', 'nombre', n, 'lien', '/budget?onglet=demandes', 'priorite', 'haute'); end if;
                                                                                    end if;
                                                                                      if private.has_perm('budget.manage') then
                                                                                          select count(*) into n from public.budget_forecasts where status = 'prevue' and due_on <= current_date + 7;
                                                                                              if n > 0 then items := items || jsonb_build_object('cle', 'previsions', 'libelle', 'Prévisions à valider', 'nombre', n, 'lien', '/budget?onglet=previsions', 'priorite', 'normale'); end if;
                                                                                                end if;
                                                                                                  if private.has_perm('security.watchlist_write') then
                                                                                                      select count(*) into n from public.watchlist_entries where status = 'a_valider';
                                                                                                          if n > 0 then items := items || jsonb_build_object('cle', 'signalements', 'libelle', 'Signalements à valider', 'nombre', n, 'lien', '/securite/signalements', 'priorite', 'haute'); end if;
                                                                                                            end if;
                                                                                                              if private.has_perm('rh.absences') then
                                                                                                                  select count(*) into n from public.hr_absences where status = 'declaree';
                                                                                                                      if n > 0 then items := items || jsonb_build_object('cle', 'absences', 'libelle', 'Absences à valider', 'nombre', n, 'lien', '/rh/agents', 'priorite', 'normale'); end if;
                                                                                                                        end if;
                                                                                                                          if private.has_perm('rh.recruit') then
                                                                                                                              select count(*) into n from public.applications where status = 'nouvelle';
                                                                                                                                  if n > 0 then items := items || jsonb_build_object('cle', 'candidatures', 'libelle', 'Nouvelles candidatures', 'nombre', n, 'lien', '/recrutement', 'priorite', 'normale'); end if;
                                                                                                                                    end if;
                                                                                                                                      if private.has_perm('rh.trainings') then
                                                                                                                                          select count(*) into n from public.agent_trainings where revoked_at is null and expires_on between current_date and current_date + 30;
                                                                                                                                              if n > 0 then items := items || jsonb_build_object('cle', 'habilitations', 'libelle', 'Habilitations d’agents qui expirent sous 30 jours', 'nombre', n, 'lien', '/rh/formations', 'priorite', 'normale'); end if;
                                                                                                                                                end if;
                                                                                                                                                  if private.has_perm('licences.manage') then
                                                                                                                                                      select count(*) into n from public.licence_requests where status in ('deposee', 'instruction');
                                                                                                                                                          if n > 0 then items := items || jsonb_build_object('cle', 'licences', 'libelle', 'Demandes d’autorisation à instruire', 'nombre', n, 'lien', '/autorisations', 'priorite', 'normale'); end if;
                                                                                                                                                            end if;
                                                                                                                                                              if private.has_perm('finance.controls') then
                                                                                                                                                                  select count(*) into n from public.tax_controls where status <> 'clos';
                                                                                                                                                                      if n > 0 then items := items || jsonb_build_object('cle', 'controles', 'libelle', 'Contrôles fiscaux en cours', 'nombre', n, 'lien', '/fiscalite/controles', 'priorite', 'normale'); end if;
                                                                                                                                                                        end if;
                                                                                                                                                                          items := items || private.convoy_todo();
  return items;
end $function$;
