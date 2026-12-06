-- Événement personnel réglé sur la mention d'un rôle : un seul message groupé.
update public.notification_events set enabled = true, mention_mode = 'destinataire', role_id = null where code = 'bulletin_paie';
select private.emit_event('bulletin_paie', 'paie-t1', '{"periode":"2026-S49"}', '111111111111111111', null, '/mes-bulletins');
select private.emit_event('bulletin_paie', 'paie-t2', '{"periode":"2026-S49"}', '222222222222222222', null, '/mes-bulletins');
select tests.ok((select count(*) = 1 from public.discord_outbox where event_type = 'bulletin_paie'), 'destinataire : un seul message groupé');
select tests.ok((select target = 'person' and payload -> 'mentions' = '["111111111111111111","222222222222222222"]'::jsonb from public.discord_outbox where event_type = 'bulletin_paie'),
  'destinataire : chaque agent mentionné');
delete from public.discord_outbox where event_type = 'bulletin_paie';
update public.notification_events set mention_mode = 'role', role_id = '1387526745946587217' where code = 'bulletin_paie';
select private.emit_event('bulletin_paie', 'paie-t' || i, '{"periode":"2026-S49"}', '1111111111111111' || i, null, '/mes-bulletins') from generate_series(10, 24) i;
select private.emit_event('bulletin_paie', 'paie-t10', '{"periode":"2026-S49"}', '111111111111111110', null, '/mes-bulletins');
select tests.ok((select count(*) = 1 from public.discord_outbox where event_type = 'bulletin_paie'), 'rôle : 15 bulletins = un seul message');
select tests.ok((select (payload ->> 'nombre')::int = 15 and target = 'role' and mention_discord_id is null from public.discord_outbox where event_type = 'bulletin_paie'), 'message groupé sans mention individuelle');
select private.emit_event('bulletin_paie', 'paie-t99', '{"periode":"2026-S50"}', '199999999999999999', null, '/mes-bulletins');
select tests.ok((select count(*) = 2 from public.discord_outbox where event_type = 'bulletin_paie'), 'autre période : autre message');
