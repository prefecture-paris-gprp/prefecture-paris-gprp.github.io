-- Déclarations en retard : relance 4 jours après la date limite, puis mise en demeure à la date limite
-- de la déclaration suivante si la semaine n'est toujours pas déposée. Chacune part en image sur Discord
-- (salon et mention réglables comme « Déclaration manquante ») et en notification dans l'espace entreprise.
-- Réglages (règles fiscales) : relanceRetard { actif, joursApres } et miseEnDemeure { actif } ;
-- le délai de régularisation après mise en demeure reprend delaiMiseEnDemeureJours (3 jours par défaut).

alter table public.company_notices drop constraint if exists company_notices_kind_check;
alter table public.company_notices add constraint company_notices_kind_check
  check (kind in ('rappel', 'retard', 'relance', 'mise_en_demeure', 'controle'));

insert into public.notification_events(code, category, label, description, variables, default_template, enabled, webhook_url, mention_mode, role_id, sort_order, attach_document)
select v.code, 'Entreprises', v.label, v.description, array['entreprise', 'message', 'lien'], '{mention} **{entreprise}** — {message}\n{lien}',
  coalesce(b.enabled, true), b.webhook_url, coalesce(b.mention_mode, 'destinataire'), b.role_id, v.sort_order, true
from (values
  ('relance_retard', 'Relance de déclaration en retard', '4 jours après la date limite sans dépôt (réglable dans les règles fiscales), avec la relance en image (sauf en mention de rôle).', 13),
  ('mise_en_demeure', 'Mise en demeure de déclarer', 'À la date limite de la déclaration suivante si la semaine n''est toujours pas déposée, avec la mise en demeure en image (sauf en mention de rôle).', 14)
) as v(code, label, description, sort_order)
left join public.notification_events b on b.code = 'declaration_manquante'
on conflict (code) do nothing;

-- Relance et mise en demeure : même mécanique que l'avis de retard (image puis message Discord).
create or replace function private.overdue_notice(p_kind text, p_company uuid, p_period text, p_deadline timestamptz, p_params jsonb,
  p_key text, p_message text)
returns void language plpgsql security definer set search_path = '' as $$
declare e public.notification_events; c public.companies; v_ref text; v_code text; v_days int;
begin
  v_code := case p_kind when 'relance' then 'relance_retard' else 'mise_en_demeure' end;
  select * into e from public.notification_events where code = v_code;
  if e.code is not null and not e.enabled then return; end if;
  if e.mention_mode = 'role' then
    perform private.enqueue_discord(v_code, p_key, p_company, p_message, '/entreprise/' || p_company);
    return;
  end if;
  if exists (select 1 from public.company_notices where outbox_key = p_key) or exists (select 1 from public.discord_outbox where idempotency_key = p_key) then return; end if;
  select * into c from public.companies where id = p_company;
  v_ref := case p_kind when 'relance' then 'RR-' else 'MD-' end || replace(p_period, '-', '') || '-' || c.code;
  v_days := greatest(1, least(30, coalesce((p_params ->> 'delaiMiseEnDemeureJours')::int, 3)));
  insert into public.company_notices(kind, ref, company_id, outbox_key, message, data)
  values (p_kind, v_ref, p_company, p_key, p_message, jsonb_build_object(
    'kind', p_kind, 'ref', v_ref, 'company', c.name, 'period', p_period, 'deadline', p_deadline, 'issuedAt', now(),
    'majorationPct', coalesce((p_params ->> 'majoration')::numeric, 0), 'delaiJours', (p_params ->> 'delaiJours')::int,
    'officePct', (p_params ->> 'majorationOffice')::numeric,
    'regularisationJours', v_days,
    'regularisationAt', case when p_kind = 'mise_en_demeure'
      then ((now() at time zone 'Europe/Paris')::date + v_days + 1)::timestamp at time zone 'Europe/Paris' end,
    'missing', (select coalesce(jsonb_agg(x.p order by x.p), '[]'::jsonb) from (
        select private.period_add(p_period, i) p from generate_series(0, 1) i) x
      where x.p < private.period_of(now())
        and not exists (select 1 from public.tax_declarations d where d.company_id = p_company and d.period = x.p and d.status in ('submitted', 'validated'))
        and not exists (select 1 from public.company_period_waivers w where w.company_id = p_company and w.period = x.p and w.revoked_at is null)),
    'lastPeriod', (select max(d.period) from public.tax_declarations d where d.company_id = p_company and d.status in ('submitted', 'validated'))));
end $$;

create or replace function private.notice_discord(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare n public.company_notices; e public.notification_events; v_code text;
begin
  select * into n from public.company_notices where id = p_id;
  if n.id is null then return; end if;
  v_code := case n.kind when 'retard' then 'declaration_manquante' when 'rappel' then 'rappel_echeance'
    when 'relance' then 'relance_retard' when 'mise_en_demeure' then 'mise_en_demeure'
    else case n.data ->> 'stage' when 'ouverture' then 'controle_ouvert' when 'convocation' then 'controle_convocation' else 'controle_clos' end end;
  select * into e from public.notification_events where code = v_code;
  if e.code is not null and not e.enabled then return; end if;
  -- Déclaration déposée entre-temps : plus besoin du message.
  if n.kind <> 'controle' and exists (select 1 from public.tax_declarations d where d.company_id = n.company_id and d.period = n.data ->> 'period' and d.status in ('submitted', 'validated')) then return; end if;
  insert into public.discord_outbox(event_type, idempotency_key, company_id, message, link, payload)
  values (v_code, n.outbox_key, n.company_id, n.message, '/entreprise/' || n.company_id || case when n.kind = 'controle' then '?onglet=controles' else '?onglet=declarations' end,
    jsonb_build_object('message', n.message, 'entreprise', n.data ->> 'company', 'ref', n.ref)
      || case when p_path is not null and coalesce(e.attach_document, true)
           then jsonb_build_object('attachment', jsonb_build_object('bucket', 'company-files', 'path', p_path, 'name', n.ref || '-' || coalesce(n.data ->> 'stage', n.kind) || '.png')) else '{}'::jsonb end)
  on conflict (idempotency_key) do nothing;
end $$;

create or replace function public.notification_test_image_kind(p_code text)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_perm('discord.manage');
  if not exists (select 1 from public.notification_events where code = p_code) then
    raise exception 'Événement inconnu' using errcode = 'P0002';
  end if;
  return case p_code when 'bulletin_emis' then 'avis' when 'rappel_echeance' then 'rappel' when 'declaration_manquante' then 'retard'
    when 'relance_retard' then 'relance' when 'mise_en_demeure' then 'mise_en_demeure'
    when 'controle_ouvert' then 'controle:ouverture' when 'controle_convocation' then 'controle:convocation' when 'controle_clos' then 'controle:cloture' end;
end $$;

-- Entreprise tenue de déclarer la semaine (active, suivie, non fermée, non dispensée, pas encore déposée).
create or replace function private.declaration_due(p_company uuid, p_period text, p_params jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.companies co
    where co.id = p_company and co.active
      and coalesce(co.activity_start_period, private.period_of(co.created_at)) <= p_period
      and p_period >= coalesce(p_params ->> 'debutSuivi', '0000-S00')
      and not exists (select 1 from public.company_sanctions s where s.company_id = co.id and s.kind = 'fermeture' and s.status in ('active', 'contestee'))
      and not exists (select 1 from public.tax_declarations d where d.company_id = co.id and d.period = p_period and d.status in ('submitted', 'validated'))
      and not exists (select 1 from public.company_period_waivers w where w.company_id = co.id and w.period = p_period and w.revoked_at is null))
$$;

create or replace function public.fiscal_tick(p_now timestamptz default now())
returns jsonb language plpgsql security definer
set search_path = '' as $$
declare
  r public.tax_rule_versions := private.current_tax_rules();
  v_period text; v_prev text; v_deadline timestamptz; v_prev_deadline timestamptz; v_open timestamptz; v_reminder timestamptz; v_hour int;
  v_relance timestamptz; v_relance_days int; v_end text;
  c record; n_open int := 0; n_remind int := 0; n_missing int := 0; n_relance int := 0; n_demeure int := 0;
begin
  if r.id is null then return jsonb_build_object('skipped', 'aucune règle fiscale'); end if;
  -- Période à déclarer = semaine précédente (Europe/Paris)
  v_period := private.period_add(private.period_of(p_now), -1);
  v_prev := private.period_add(v_period, -1);
  v_open := (private.period_monday(v_period) + 7)::timestamp at time zone 'Europe/Paris';
  v_deadline := private.period_deadline(v_period, (r.params ->> 'delaiJours')::int);
  v_prev_deadline := private.period_deadline(v_prev, (r.params ->> 'delaiJours')::int);
  -- Rappel N heures avant l'échéance (2 h par défaut, soit 22h00 pour une échéance à 23h59).
  v_hour := greatest(1, least(48, coalesce((r.params -> 'rappelEcheance' ->> 'heuresAvant')::int, 2)));
  v_reminder := v_deadline - make_interval(hours => v_hour);
  -- Relance N jours après la date limite (4 par défaut).
  v_relance_days := greatest(1, least(6, coalesce((r.params -> 'relanceRetard' ->> 'joursApres')::int, 4)));

  for c in
    select co.id, co.name from public.companies co
    where co.active
      and coalesce(co.activity_start_period, private.period_of(co.created_at)) <= v_period
      and v_period >= coalesce(r.params ->> 'debutSuivi', '0000-S00')
      -- Pas de rappel pour une entreprise frappée d'une fermeture active
      and not exists (select 1 from public.company_sanctions s where s.company_id = co.id and s.kind = 'fermeture' and s.status in ('active', 'contestee'))
  loop
    if exists (select 1 from public.tax_declarations d where d.company_id = c.id and d.period = v_period and d.status in ('submitted', 'validated')) then
      continue;
    end if;
    -- Semaine dispensée par les Finances publiques : ni rappel, ni « manquante ».
    if exists (select 1 from public.company_period_waivers w where w.company_id = c.id and w.period = v_period and w.revoked_at is null) then
      continue;
    end if;
    v_end := to_char(v_deadline at time zone 'Europe/Paris' - interval '1 minute', 'DD/MM/YYYY à HH24"h"MI');
    if p_now >= v_open and p_now < v_deadline then
      perform private.enqueue_discord('periode_ouverte', 'open-' || c.id || '-' || v_period, c.id,
        'La période de déclaration ' || v_period || ' est ouverte jusqu''au ' || v_end || ' (heure de Paris).', '/entreprise/' || c.id);
      perform private.notify_company(c.id, 'fiscalite', 'Période ' || v_period || ' ouverte à la déclaration', '/entreprise/' || c.id, 'normal', 'open-' || v_period);
      n_open := n_open + 1;
    end if;
    if coalesce((r.params -> 'rappelEcheance' ->> 'actif')::boolean, true) and p_now >= v_reminder and p_now < v_deadline then
      perform private.reminder_notice(c.id, v_period, v_deadline, r.params, 'remind-' || c.id || '-' || v_period,
        'Rappel : plus que ' || v_hour || ' h pour déposer la déclaration ' || v_period || ' (échéance ' || v_end || ', heure de Paris).');
      perform private.notify_company(c.id, 'fiscalite', 'Rappel : échéance de déclaration ' || v_period, '/entreprise/' || c.id, 'high', 'remind-' || v_period);
      n_remind := n_remind + 1;
    end if;
    if p_now >= v_deadline then
      perform private.late_notice(c.id, v_period, v_deadline, r.params, 'missing-' || c.id || '-' || v_period,
        'La déclaration ' || v_period || ' n''a pas été déposée avant la date limite : '
          || case when coalesce((r.params ->> 'majoration')::numeric, 0) > 0
               then 'la majoration automatique de ' || trim(to_char((r.params ->> 'majoration')::numeric, 'FM999990.##')) || ' % s''applique au montant dû.'
               else 'elle est signalée comme manquante.' end
          || ' Déposez-la sans attendre.');
      perform private.notify_company(c.id, 'fiscalite', 'Déclaration ' || v_period || ' manquante', '/entreprise/' || c.id, 'urgent', 'missing-' || v_period);
      perform private.notify_perm('finance.declarations', 'fiscalite', 'Déclaration manquante : ' || c.name || ' (' || v_period || ')',
        null, '/entreprise/' || c.id, 'normal', 'companies', c.id::text, 'missing-' || c.id || '-' || v_period);
      n_missing := n_missing + 1;
    end if;
    -- Relance : toujours rien N jours après la date limite.
    if coalesce((r.params -> 'relanceRetard' ->> 'actif')::boolean, true) and p_now >= v_deadline + make_interval(days => v_relance_days) then
      perform private.overdue_notice('relance', c.id, v_period, v_deadline, r.params, 'relance-' || c.id || '-' || v_period,
        'Relance : la déclaration ' || v_period || ' n''est toujours pas déposée (date limite dépassée depuis ' || v_relance_days || ' jours, le '
          || v_end || '). Déposez-la avant la date limite de la semaine suivante pour éviter une mise en demeure.');
      perform private.notify_company(c.id, 'fiscalite', 'Relance : déclaration ' || v_period || ' toujours manquante', '/entreprise/' || c.id, 'urgent', 'relance-' || v_period);
      n_relance := n_relance + 1;
    end if;
  end loop;

  -- Mise en demeure : la semaine d'avant n'est toujours pas déposée à la date limite de la déclaration suivante.
  if coalesce((r.params -> 'miseEnDemeure' ->> 'actif')::boolean, true) and p_now >= v_deadline then
    for c in select co.id, co.name from public.companies co where private.declaration_due(co.id, v_prev, r.params) loop
      perform private.overdue_notice('mise_en_demeure', c.id, v_prev, v_prev_deadline, r.params, 'demeure-' || c.id || '-' || v_prev,
        'Mise en demeure : la déclaration ' || v_prev || ' n''a toujours pas été déposée et la date limite de la déclaration suivante est passée. '
          || 'Vous disposez de ' || greatest(1, least(30, coalesce((r.params ->> 'delaiMiseEnDemeureJours')::int, 3)))
          || ' jours pour régulariser, faute de quoi les Finances publiques peuvent procéder à une taxation d''office'
          || case when (r.params ->> 'majorationOffice') is not null
               then ' (majoration de ' || trim(to_char((r.params ->> 'majorationOffice')::numeric, 'FM999990.##')) || ' %)' else '' end || '.');
      perform private.notify_company(c.id, 'fiscalite', 'Mise en demeure : déclaration ' || v_prev, '/entreprise/' || c.id, 'urgent', 'demeure-' || v_prev);
      perform private.notify_perm('finance.declarations', 'fiscalite', 'Mise en demeure envoyée : ' || c.name || ' (' || v_prev || ')',
        null, '/entreprise/' || c.id, 'normal', 'companies', c.id::text, 'demeure-' || c.id || '-' || v_prev);
      n_demeure := n_demeure + 1;
    end loop;
  end if;
  return jsonb_build_object('period', v_period, 'opened', n_open, 'reminded', n_remind, 'missing', n_missing,
    'relances', n_relance, 'misesEnDemeure', n_demeure);
end $$;
