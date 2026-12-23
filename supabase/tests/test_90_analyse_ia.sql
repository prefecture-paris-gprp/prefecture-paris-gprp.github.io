-- Analyse IA des déclarations : mise en file au dépôt, contexte, résultat ajouté aux alertes, réglage
create function tests.rev90(p uuid) returns public.declaration_ai_reviews language sql security definer set search_path = '' as $$ select * from public.declaration_ai_reviews where declaration_id = p $$;
create function tests.ia90(p uuid) returns bigint language sql security definer set search_path = '' as $$ select count(*) from public.declaration_alerts where declaration_id = p and code like 'ia\_%' and resolved_at is null $$;
create function tests.claim90(p uuid) returns jsonb language sql security definer set search_path = '' as $$ select public.declaration_ai_claim(5, p) $$;
create function tests.result90(p uuid, r jsonb, e text) returns int language sql security definer set search_path = '' as $$ select public.declaration_ai_result(p, r, 'gemini-test', e) $$;
create function tests.check90(p uuid) returns int language sql security definer set search_path = '' as $$ select private.declaration_check(p) $$;
grant execute on function tests.rev90(uuid), tests.ia90(uuid), tests.claim90(uuid), tests.result90(uuid, jsonb, text), tests.check90(uuid) to authenticated;
create temp table u90 as select tests.create_user('Fisc', '100000000000000190') as fisc, tests.create_user('Patron', '500000000000000290') as boss;
grant select on u90 to authenticated;
select tests.approve((select fisc from u90), array['companies.manage', 'finance.declarations', 'finance.read', 'finance.rules']);
create temp table k90(c uuid, p text, d1 uuid, d2 uuid, c2 uuid); grant all on k90 to authenticated;

select tests.login((select fisc from u90));
insert into k90(c, p, c2) select public.company_create('Analyse SA', 'Garage', '500000000000000290', 'Jean ANALYSE', 'aucune', null, 't'), private.period_of(now()),
  public.company_create('Voisin SARL', 'garage', null, null, 'aucune', null, 't');
select tests.ok((public.declaration_ai_settings() ->> 'actif')::boolean, 'analyse IA activée par défaut');
select tests.ok(public.declaration_ai_settings() ->> 'sensibilite' = 'basse', 'sensibilité basse par défaut');
select tests.throws($$select public.declaration_ai_settings_save(true, 'extreme')$$, 'sensibilité inconnue refusée', '22023');
select public.declaration_ai_settings_save(true, 'haute');
select tests.logout();

select tests.login((select boss from u90));
update k90 set d1 = public.declaration_submit((select c from k90), private.period_add((select p from k90), -1), 500000, 20000, '[]', 'Jean ANALYSE', null, false, null, null);
select tests.ok((tests.rev90((select d1 from k90))).status = 'pending', 'la déclaration déposée est mise en file pour l''IA');
select tests.throws($$select public.declaration_ai_request((select d1 from k90))$$, 'une entreprise ne relance pas l''analyse', '42501');
select tests.throws($$select public.declaration_ai_claim(5, null)$$, 'la file est réservée au serveur', '42501');
select tests.ok((select count(*) from public.declaration_ai_reviews) = 0, 'l''entreprise ne lit pas les analyses');
select tests.logout();

select tests.ok((select jsonb_array_length(tests.claim90((select d1 from k90)))) = 1, 'le serveur prend la déclaration en charge');
select tests.ok((tests.rev90((select d1 from k90))).status = 'running' and (tests.rev90((select d1 from k90))).attempts = 1, 'analyse en cours, 1re tentative');
select tests.ok(jsonb_array_length(tests.claim90(null)) = 0, 'rien à reprendre pendant l''analyse');
update public.declaration_ai_reviews set status = 'pending' where declaration_id = (select d1 from k90);
select tests.ok((select (x -> 'context' -> 'declaration' ->> 'ca')::bigint = 500000 and x -> 'context' -> 'entreprise' ->> 'activite' = 'Garage'
  and jsonb_typeof(x -> 'context' -> 'historique') = 'array' and x -> 'context' ? 'secteur' and x -> 'context' ? 'alertes_regles'
  from jsonb_array_elements(tests.claim90((select d1 from k90))) x), 'contexte : déclaration, entreprise, historique, secteur, alertes des règles');

select tests.ok(tests.result90((select d1 from k90), null, 'Gemini indisponible') = 0 and (tests.rev90((select d1 from k90))).status = 'error', 'erreur enregistrée, nouvelle tentative possible');
select tests.ok(tests.result90((select d1 from k90), '{"resume":"CA très au-dessus du secteur.","risque":2,"anomalies":[
  {"titre":"CA hors norme","explication":"Dix fois la médiane du secteur.","niveau":2},
  {"titre":"Aucun salarié","explication":"Un garage sans salarié déclaré.","niveau":7},
  {"titre":"  ","explication":"vide","niveau":1}]}', null) = 2, 'deux anomalies ajoutées (titre vide ignoré)');
select tests.ok((tests.rev90((select d1 from k90))).status = 'done' and (tests.rev90((select d1 from k90))).risque = 2
  and jsonb_array_length((tests.rev90((select d1 from k90))).anomalies) = 2, 'analyse terminée avec résumé et risque');
select tests.ok(tests.ia90((select d1 from k90)) = 2, 'anomalies IA visibles dans les alertes');
select tests.ok(exists (select 1 from public.declaration_alerts where declaration_id = (select d1 from k90) and code like 'ia\_%' and level = 3 and message like 'IA — Aucun salarié%'), 'niveau borné à 3, message préfixé « IA »');
select tests.check90((select d1 from k90));
select tests.ok(tests.ia90((select d1 from k90)) = 2, 'le recontrôle par les règles garde les anomalies IA');

select tests.login((select fisc from u90));
select tests.ok((select count(*) from public.declaration_ai_reviews where declaration_id = (select d1 from k90)) = 1, 'les agents des finances lisent l''analyse');
select public.declaration_alert_resolve((select id from public.declaration_alerts where declaration_id = (select d1 from k90) and message like 'IA — CA hors norme%'), 'Vérifié : vente exceptionnelle');
select public.declaration_ai_request((select d1 from k90));
select tests.ok((tests.rev90((select d1 from k90))).status = 'pending' and (tests.rev90((select d1 from k90))).requested_by_name is not null, 'nouvelle analyse demandée par un agent');
select tests.logout();
select tests.ok(jsonb_array_length(tests.claim90((select d1 from k90))) = 1, 'reprise par le serveur');
select tests.ok(tests.result90((select d1 from k90), '{"resume":"ok","risque":1,"anomalies":[{"titre":"CA hors norme","explication":"x","niveau":2}]}', null) = 0
  and tests.ia90((select d1 from k90)) = 0, 'une anomalie déjà classée n''est pas rouverte, les autres sont remplacées');

select tests.login((select fisc from u90));
select public.declaration_ai_settings_save(false);
select tests.ok(not (public.declaration_ai_settings() ->> 'actif')::boolean, 'analyse IA désactivée');
select tests.logout();
select tests.login((select boss from u90));
update k90 set d2 = public.declaration_submit((select c from k90), private.period_add((select p from k90), -2), 100000, 0, '[]', 'Jean ANALYSE', null, false, null, null);
select tests.logout();
select tests.ok(tests.rev90((select d2 from k90)) is null or (tests.rev90((select d2 from k90))).declaration_id is null, 'désactivée : pas de mise en file');

-- Sensibilité
select tests.login((select fisc from u90));
select public.declaration_ai_settings_save(true, 'basse');
select tests.ok(public.declaration_ai_settings() ->> 'sensibilite' = 'basse' and (public.declaration_ai_settings() ->> 'actif')::boolean, 'sensibilité basse enregistrée');
select public.declaration_ai_settings_save(false);
select tests.ok(public.declaration_ai_settings() ->> 'sensibilite' = 'basse', 'la sensibilité est conservée si on ne la précise pas');
select public.declaration_ai_settings_save(true, 'basse');
select tests.logout();
select tests.ok(tests.result90((select d1 from k90), '{"resume":"r","risque":3,"anomalies":[{"titre":"Fraude nette","explication":"x","niveau":3},{"titre":"A vérifier","explication":"x","niveau":2},{"titre":"Info","explication":"x","niveau":1}]}', null) = 1
  and tests.ia90((select d1 from k90)) = 1, 'basse : seule l''anomalie grave devient une alerte');
select tests.ok(jsonb_array_length((tests.rev90((select d1 from k90))).anomalies) = 3, 'basse : toutes les remarques restent dans la fiche d''analyse');
select tests.ok(tests.result90((select d1 from k90), '{"resume":"r","risque":1,"anomalies":[{"titre":"Grave isolée","explication":"x","niveau":3}]}', null) = 0
  and tests.ia90((select d1 from k90)) = 0, 'basse : rien si l''IA juge le risque faible');
select tests.login((select fisc from u90));
select public.declaration_ai_settings_save(true, 'normale');
select tests.logout();
select tests.ok(tests.result90((select d1 from k90), '{"resume":"r","risque":1,"anomalies":[{"titre":"A vérifier","explication":"x","niveau":2},{"titre":"Info","explication":"x","niveau":1}]}', null) = 1, 'normale : à partir de « à vérifier »');
