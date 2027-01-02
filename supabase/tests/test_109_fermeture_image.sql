-- Fermeture administrative : message Discord avec l'arrêté en image.
create temp table u as select tests.create_user('Agent sanctions 109', '100000000000010901') as a;
grant select on u to authenticated;
select tests.approve((select a from u), array['companies.sanctions']);
insert into public.companies(code, name, activity) values ('ENT-FERM109', 'Garage Fermé', 'Garage');
create temp table k(co uuid, s1 uuid, s2 uuid, s3 uuid);
insert into k(co) select id from public.companies where code = 'ENT-FERM109';
grant all on k to authenticated;
update public.notification_events set enabled = true, mention_mode = 'destinataire', attach_document = true where code = 'fermeture';

select tests.login((select a from u));
update k set s1 = public.sanction_create((select co from k), 'fermeture', 'Dissimulation de recettes', current_date, 'Finances publiques', null, now(), now() + interval '3 days');
select tests.logout();

select tests.ok((select count(*) = 1 from public.company_notices where outbox_key = 'sanction-' || (select s1 from k) and kind = 'fermeture'
  and data ->> 'company' = 'Garage Fermé' and data ->> 'reason' = 'Dissimulation de recettes' and data ->> 'endsAt' is not null), 'fermeture : arrêté à dessiner');
select tests.ok((select count(*) = 0 from public.discord_outbox where idempotency_key = 'sanction-' || (select s1 from k)), 'pas de message avant l''image');
select tests.ok((select count(*) = 0 from public.company_notices_pending(50) where kind = 'fermeture'), 'les rappels ne prennent pas les fermetures');
select tests.ok((select count(*) = 1 from public.fermeture_notices_pending(10) where company_id = (select co from k)), 'file des fermetures');

select public.company_notice_result((select id from public.company_notices where outbox_key = 'sanction-' || (select s1 from k)), (select co from k)::text || '/sanctions/x.png', null);
select tests.ok((select count(*) = 1 from public.discord_outbox where idempotency_key = 'sanction-' || (select s1 from k) and event_type = 'fermeture'
  and payload -> 'attachment' ->> 'path' like '%/sanctions/x.png' and link like '%onglet=sanctions'), 'message Discord avec l''arrêté de fermeture');

-- Autre sanction : message texte, sans image.
select tests.login((select a from u));
update k set s2 = public.sanction_create((select co from k), 'avertissement', 'Retards', current_date, null, null, null, null);
select tests.logout();
select tests.ok((select count(*) = 1 from public.discord_outbox where idempotency_key = 'sanction-' || (select s2 from k) and not payload ? 'attachment'), 'avertissement : texte seul');

-- Image non produite : le message part quand même après 10 minutes.
select tests.login((select a from u));
update k set s3 = public.sanction_create((select co from k), 'fermeture', 'Récidive', current_date, null, null, now(), null);
select tests.logout();
update public.company_notices set created_at = now() - interval '11 minutes' where outbox_key = 'sanction-' || (select s3 from k);
select private.fermeture_notices_fallback();
select tests.ok((select count(*) = 1 from public.discord_outbox where idempotency_key = 'sanction-' || (select s3 from k) and not payload ? 'attachment'), 'filet : message sans image');

-- Document non joint : message texte immédiat.
update public.notification_events set attach_document = false where code = 'fermeture';
select tests.login((select a from u));
select public.sanction_create((select co from k), 'fermeture', 'Sans image', current_date, null, null, now(), null);
select tests.logout();
select tests.ok((select count(*) = 1 from public.discord_outbox o join public.company_sanctions s on o.idempotency_key = 'sanction-' || s.id
  where s.reason = 'Sans image'), 'document non joint : message texte immédiat');
