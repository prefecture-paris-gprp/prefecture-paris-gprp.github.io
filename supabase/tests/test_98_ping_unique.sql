-- Pas de seconde mention du rôle pour la même chose
update public.notification_events set enabled = true, mention_mode = 'role', role_id = '777777777777777777' where code = 'bulletin_paie';
delete from public.discord_outbox where event_type = 'bulletin_paie';
select private.emit_event('bulletin_paie', 'paie-t98-a', '{"periode":"2026-S98"}', '500000000000000098', null, '/mes-bulletins');
select private.emit_event('bulletin_paie', 'paie-t98-b', '{"periode":"2026-S98"}', '500000000000000099', null, '/mes-bulletins');
select tests.ok((select count(*) = 1 and bool_and(target = 'role') from public.discord_outbox where event_type = 'bulletin_paie'), 'annonce groupée au rôle');
-- L'annonce est partie ; un bulletin ajouté plus tard pour un seul agent
update public.discord_outbox set status = 'sent', created_at = now() - interval '1 hour' where event_type = 'bulletin_paie';
select private.emit_event('bulletin_paie', 'paie-t98-c', '{"periode":"2026-S98"}', '500000000000000097', null, '/mes-bulletins');
select tests.ok((select target = 'person' and (payload ->> 'personne_seule')::boolean and payload -> 'mentions' = '["500000000000000097"]'::jsonb
  from public.discord_outbox where payload -> 'keys' ? 'paie-t98-c'), 'déjà annoncé : seule la personne concernée est mentionnée');
select private.emit_event('bulletin_paie', 'paie-t98-d', '{"periode":"2026-S98"}', '500000000000000096', null, '/mes-bulletins');
select tests.ok((select count(*) = 1 from public.discord_outbox where target = 'person' and event_type = 'bulletin_paie'), 'les personnes suivantes sont regroupées dans le même message');
select private.emit_event('bulletin_paie', 'paie-t98-c', '{"periode":"2026-S98"}', '500000000000000097', null, '/mes-bulletins');
select tests.ok((select count(*) = 2 from public.discord_outbox where event_type = 'bulletin_paie'), 'même bulletin : aucun nouvel envoi');
-- Autre période : nouvelle annonce au rôle
select private.emit_event('bulletin_paie', 'paie-t98-e', '{"periode":"2026-S99"}', '500000000000000098', null, '/mes-bulletins');
select tests.ok((select target = 'role' from public.discord_outbox where payload -> 'keys' ? 'paie-t98-e'), 'nouvelle période : le rôle est mentionné');
