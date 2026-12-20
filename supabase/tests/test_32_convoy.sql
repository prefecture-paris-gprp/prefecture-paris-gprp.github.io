-- Convoyage de fonds
-- Lecture de contrôle (contourne la RLS) pour vérifier l'état depuis n'importe quelle session.
create function tests.orders() returns setof public.convoy_orders language sql security definer set search_path = '' as $$ select * from public.convoy_orders $$;
create function tests.deposits() returns setof public.convoy_deposits language sql security definer set search_path = '' as $$ select * from public.convoy_deposits $$;
grant execute on function tests.orders(), tests.deposits() to authenticated;
create temp table u as select tests.create_user('Admin', '100000000000000061') as admin, tests.create_user('Patron', '500000000000000061') as boss,
  tests.create_user('Convoyeur', '500000000000000062') as convoy, tests.create_user('Agent', '100000000000000063') as agent;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage', 'finance.declarations', 'finance.read', 'convoy.manage']);
select tests.approve((select agent from u), array['rh.read']);
create temp table k(c uuid, v uuid, p text, d uuid, o1 uuid, o2 uuid, dep uuid, slot uuid, t1 timestamptz, d2 uuid); grant all on k to authenticated;

select tests.login((select admin from u));
insert into k(c, v, p) select public.company_create('Garage Ouest', 'Garage', '500000000000000061', 'Jean OUEST', 'aucune', null, 't'),
  public.company_create('Fourgons Sûrs', 'Convoyage de fonds', '500000000000000062', 'Marc FORT', 'aucune', null, 't'), private.period_of(now());
select tests.logout();

-- Sans convoyeur désigné, un bulletin ne crée aucune collecte
select tests.login((select boss from u));
update k set d = public.declaration_submit((select c from k), private.period_add((select p from k), -3), 300000, 20000, '[]', 'Jean OUEST', null, false, null, null);
select tests.logout();
select tests.login((select admin from u));
select public.declaration_review((select d from k), true);
select tests.ok((select count(*) from public.convoy_orders) = 0, 'pas de convoyeur : pas de collecte');

-- Désignation
select public.convoy_designate((select v from k), true, 'Contrat de convoyage');
select tests.ok((select convoyeur from public.companies where id = (select v from k)), 'entreprise désignée convoyeur');
select tests.logout();
select tests.login((select boss from u));
select tests.throws($$select public.convoy_designate((select c from k), true)$$, 'une entreprise ne se désigne pas', '42501');
-- Bulletin émis → ordre de collecte
update k set d = public.declaration_submit((select c from k), private.period_add((select p from k), -2), 500000, 50000, '[]', 'Jean OUEST', null, false, null, null);
select tests.logout();
select tests.login((select admin from u));
select public.declaration_review((select d from k), true);
update k set o1 = (select id from tests.orders() where company_id = (select c from k));
select tests.ok((select direction = 'recuperer' and convoy_id = (select v from k) and status = 'a_planifier'
  and amount = (select sum(amount) from public.tax_assessments where company_id = (select c from k) and status = 'a_payer')
  and jsonb_array_length(allocations) = 2 and allocations -> 1 ->> 'type' = 'bulletin'
  from tests.orders() where id = (select o1 from k)), 'ordre de collecte : bulletin + bulletin précédent impayé');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select convoy from u) and title like 'Collecte à effectuer : Garage Ouest%') = 1, 'convoyeur notifié');
select tests.ok((select count(*) from public.notifications where user_id = (select boss from u) and title like 'Collecte de fonds : indiquez vos disponibilités%') = 1, 'entreprise invitée à donner ses disponibilités');
select tests.login((select boss from u));
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' like 'collecte-%'), 'à faire entreprise : disponibilités à indiquer');
select tests.logout();
select tests.login((select convoy from u));
select tests.ok(not exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' like 'rdv-%'), 'convoyeur : rien à fixer sans disponibilité');
select tests.ok(jsonb_array_length(public.convoy_schedule_options((select o1 from k)) -> 'windows') = 0, 'aucune disponibilité proposée');
select tests.logout();

-- Disponibilités de l'entreprise
select tests.login((select boss from u));
select tests.ok(public.convoy_availability_add((select c from k), date_trunc('hour', now()) + interval '1 day', date_trunc('hour', now()) + interval '1 day 2 hours', 'Garage, rue de la Gare', 'Sonner à l''atelier', 2) = 2, 'disponibilités créées sur 2 semaines');
select tests.throws($$select public.convoy_availability_add((select c from k), now() + interval '2 hours', now() + interval '1 hour', 'Garage')$$, 'créneau incohérent refusé', '22023');
select tests.throws($$select public.convoy_availability_add((select c from k), now() + interval '1 hour', now() + interval '2 hours', '')$$, 'lieu obligatoire', '22023');
update k set slot = (public.convoy_availability_list((select c from k)) -> 0 ->> 'id')::uuid;
update k set t1 = (public.convoy_availability_list((select c from k)) -> 0 ->> 'starts_at')::timestamptz + interval '15 minutes';
select tests.ok(jsonb_array_length(public.convoy_orders_list(null, (select c from k))) = 1, 'l''entreprise voit sa collecte');
select tests.throws($$select public.convoy_orders_list((select v from k))$$, 'mais pas la liste du convoyeur', '42501');
select tests.throws($$select public.convoy_schedule((select o1 from k), (select slot from k), (select t1 from k))$$, 'l''entreprise ne fixe pas l''horaire', '42501');
select tests.ok(not exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' like 'collecte-%'), 'à faire entreprise levé');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select convoy from u) and title like 'Disponibilités publiées : Garage Ouest%') = 1, 'convoyeur prévenu des disponibilités');
select tests.login((select agent from u));
select tests.throws($$select public.convoy_availability_add((select c from k), now() + interval '1 day', now() + interval '25 hours', 'Garage')$$, 'un tiers ne publie pas de disponibilités', '42501');
select tests.logout();

-- Le convoyeur fixe le rendez-vous
select tests.login((select convoy from u));
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' like 'rdv-%'), 'à faire convoyeur : rendez-vous à fixer');
select tests.ok(jsonb_array_length(public.convoy_schedule_options((select o1 from k)) -> 'windows') = 2, 'deux disponibilités proposées');
select tests.ok(jsonb_array_length(public.convoy_availability_list((select c from k))) = 2, 'le convoyeur voit les disponibilités de l''entreprise');
select tests.throws($$select public.convoy_schedule((select o1 from k), (select slot from k), (select t1 from k) + interval '7 minutes')$$, 'horaire hors pas de 5 min refusé', '22023');
select tests.throws($$select public.convoy_schedule((select o1 from k), (select slot from k), (select t1 from k) + interval '3 hours')$$, 'horaire hors disponibilité refusé', '22023');
select public.convoy_schedule((select o1 from k), (select slot from k), (select t1 from k), 'Fourgon n°1');
select tests.ok((select status = 'planifie' and place = 'Garage, rue de la Gare' and appointment_at = (select t1 from k) from tests.orders() where id = (select o1 from k)), 'rendez-vous fixé avec le lieu de l''entreprise');
select tests.ok(jsonb_array_length(public.convoy_availability_list((select c from k)) -> 0 -> 'booked') = 1, 'rendez-vous visible sur la disponibilité');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select boss from u) and title like 'Rendez-vous de collecte fixé : Fourgons Sûrs passe le%') = 1, 'entreprise prévenue du rendez-vous');

-- Ordre manuel (somme à remettre) : le convoyeur ne peut pas avoir deux rendez-vous à la même heure
select tests.login((select admin from u));
update k set o2 = public.convoy_order_create((select c from k), 'remettre', 10000, 'Aide au démarrage');
select tests.logout();
select tests.login((select convoy from u));
select tests.ok(jsonb_array_length(public.convoy_schedule_options((select o2 from k)) -> 'busy') = 1, 'horaire déjà pris signalé');
select tests.throws($$select public.convoy_schedule((select o2 from k), (select slot from k), (select t1 from k))$$, 'double rendez-vous refusé', '23505');
select public.convoy_schedule((select o2 from k), (select slot from k), (select t1 from k) + interval '30 minutes');
select public.convoy_unbook((select o2 from k), 'Fourgon indisponible');
select tests.ok((select status from tests.orders() where id = (select o2 from k)) = 'a_planifier', 'rendez-vous annulé par le convoyeur');
select public.convoy_schedule((select o2 from k), (select slot from k), (select t1 from k) + interval '30 minutes');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select boss from u) and title like 'Rendez-vous de collecte annulé par Fourgons Sûrs%') = 1, 'entreprise prévenue de l''annulation');
-- L'entreprise retire une disponibilité : les rendez-vous qu'elle contient sont annulés
select tests.login((select boss from u));
select tests.throws($$select public.convoy_availability_cancel((select slot from k), '')$$, 'motif obligatoire', '22023');
select tests.ok(public.convoy_availability_cancel((select slot from k), 'Fermeture exceptionnelle') = 2, 'deux rendez-vous annulés');
select tests.logout();
select tests.ok((select count(*) from tests.orders() where status = 'a_planifier') = 2, 'collectes remises à fixer');
select tests.ok((select count(*) from public.notifications where user_id = (select convoy from u) and title like 'Rendez-vous annulé par Garage Ouest%') = 2, 'convoyeur prévenu');
select tests.login((select convoy from u));
update k set slot = (public.convoy_schedule_options((select o1 from k)) -> 'windows' -> 0 ->> 'id')::uuid;
update k set t1 = (public.convoy_schedule_options((select o1 from k)) -> 'windows' -> 0 ->> 'starts_at')::timestamptz;
select public.convoy_schedule((select o1 from k), (select slot from k), (select t1 from k));
select public.convoy_schedule((select o2 from k), (select slot from k), (select t1 from k) + interval '5 minutes');
select tests.logout();

-- Passages
select tests.login((select convoy from u));
select tests.throws($$select public.convoy_passage((select o1 from k), true, 1000)$$, 'montant différent sans observation refusé', '22023');
select public.convoy_passage((select o1 from k), true, null, null);
select tests.ok((select status = 'effectue' and passage_amount = amount from tests.orders() where id = (select o1 from k)), 'passage validé au montant attendu');
select tests.throws($$select public.convoy_passage((select o1 from k), true)$$, 'pas deux fois', '22023');
select tests.throws($$select public.convoy_passage((select o2 from k), false)$$, 'motif obligatoire si non effectué', '22023');
select public.convoy_passage((select o2 from k), false, null, 'Entreprise fermée');
select tests.ok((select status from tests.orders() where id = (select o2 from k)) = 'a_planifier', 'non effectué : à replanifier');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select admin from u) and title like 'Collecte non effectuée%') = 1, 'Préfecture prévenue du passage manqué');
select tests.login((select admin from u));
select public.convoy_order_cancel((select o2 from k), 'Versée au guichet');
select tests.ok((select status from tests.orders() where id = (select o2 from k)) = 'annule', 'ordre annulé par la Préfecture');
select tests.throws($$select public.convoy_designate((select v from k), false)$$, 'retrait impossible tant qu''une collecte est à déposer', '22023');
select tests.logout();

-- Valider la collecte : date et heure du dépôt, notification à la Préfecture
select tests.login((select convoy from u));
select tests.throws($$select public.convoy_deposit_create((select v from k), now() - interval '1 hour')$$, 'date passée refusée', '22023');
update k set dep = public.convoy_deposit_create((select v from k), now() + interval '2 days', 'Fourgon n°2');
select tests.ok((select net = (select amount from tests.orders() where id = (select o1 from k)) and orders_count = 1 and status = 'prevu'
  from tests.deposits() where id = (select dep from k)), 'dépôt prévu avec le total collecté');
select tests.throws($$select public.convoy_deposit_create((select v from k), now() + interval '3 days')$$, 'plus rien à déposer', '22023');
select public.convoy_deposit_reschedule((select dep from k), now() + interval '3 days', 'Fourgon en panne');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select admin from u) and priority = 'high' and title like 'Dépôt de fonds à la Préfecture le%') = 1, 'Préfecture notifiée du dépôt');
select tests.ok((select count(*) from public.notifications where user_id = (select admin from u) and title like 'Dépôt de fonds reporté%') = 1, 'et de son report');
select tests.login((select admin from u));
select tests.ok(exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' = 'depots'), 'à faire : dépôt à réceptionner');

-- Réception : paiement enregistré sur le bulletin
select tests.throws($$select public.convoy_deposit_receive((select dep from k), 1)$$, 'écart sans explication refusé', '22023');
select public.convoy_deposit_receive((select dep from k), (select net from tests.deposits() where id = (select dep from k)));
select tests.ok((select status from tests.deposits() where id = (select dep from k)) = 'recu', 'dépôt réceptionné');
select tests.ok((select status from public.tax_assessments where declaration_id = (select d from k)) = 'payee', 'bulletin payé');
select tests.ok((select count(*) from public.company_payments where method = 'convoyeur' and company_id = (select c from k)) = 2, 'paiement réparti (convoyeur) : un par ligne');
select tests.ok((select count(*) from public.tax_assessments where company_id = (select c from k) and status = 'a_payer') = 0, 'bulletin précédent soldé aussi');
select tests.ok((select status from tests.orders() where id = (select o1 from k)) = 'effectue', 'la collecte reste effectuée');
select tests.throws($$select public.convoy_deposit_receive((select dep from k), 1, 'x')$$, 'pas deux réceptions', 'P0002');
select tests.logout();

-- Rectificative : l'ancienne collecte est annulée, une nouvelle est créée à la validation
select tests.login((select boss from u));
update k set d2 = public.declaration_submit((select c from k), private.period_add((select p from k), -1), 400000, 20000, '[]', 'Jean OUEST', null, false, null, null);
select tests.logout();
select tests.login((select admin from u)); select public.declaration_review((select d2 from k), true); select tests.logout();
select tests.login((select boss from u));
select tests.ok(not exists (select 1 from jsonb_array_elements(public.my_todo()) e where e ->> 'cle' like 'collecte-%'), 'disponibilités déjà publiées : rien à indiquer');
update k set d2 = public.declaration_submit((select c from k), private.period_add((select p from k), -1), 350000, 20000, '[]', 'Jean OUEST', null, false, (select d2 from k), null);
select tests.logout();
select tests.ok((select status from tests.orders() where label like 'Bulletin%' and status <> 'effectue' order by created_at limit 1) = 'annule', 'collecte du bulletin remplacé annulée');
select tests.login((select admin from u)); select public.declaration_review((select d2 from k), true); select tests.logout();
select tests.ok((select count(*) from tests.orders() where status = 'a_planifier') = 1, 'nouvelle collecte pour le bulletin rectifié');

-- Paiement direct au guichet : la collecte est annulée
select tests.approve((select admin from u), array['finance.payments']);
select tests.login((select admin from u));
select public.payment_record((select c from k), a.id, null, a.amount, 'virement', null, 'k-guichet-' || a.id) from public.tax_assessments a where a.status = 'a_payer' and a.company_id = (select c from k);
select tests.ok((select count(*) from tests.orders() where status = 'a_planifier') = 0, 'payé au guichet : collecte annulée');
-- Affectation à un convoyeur attitré
select public.convoy_assign((select c from k), (select v from k));
select tests.throws($$select public.convoy_assign((select v from k), (select c from k))$$, 'affectation à une entreprise non convoyeur refusée', '22023');
select tests.ok(jsonb_array_length(public.convoy_overview() -> 'convoyeurs') = 1, 'vue d''ensemble');
select public.convoy_designate((select v from k), false, 'Fin du contrat');
select tests.ok((select convoyeur_id from public.companies where id = (select c from k)) is null, 'retrait : affectations effacées');
select tests.logout();

-- Sans permission
select tests.login((select agent from u));
select tests.throws($$select public.convoy_orders_list()$$, 'agent sans permission : pas de liste', '42501');
select tests.throws($$select public.convoy_overview()$$, 'ni de vue d''ensemble', '42501');
select tests.ok((select count(*) from public.convoy_orders) = 0, 'ni de lecture directe');
select tests.logout();
