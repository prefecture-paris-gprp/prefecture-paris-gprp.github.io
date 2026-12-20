-- Bulletin : « à régler cette semaine » et collecte du convoyeur.
--
-- À chaque émission d'un bulletin, on calcule ce que l'entreprise doit régler en plus de
-- l'impôt de la semaine, au plus tard à l'échéance du bulletin :
--   * les versements d'échéancier arrivés à échéance (et pas encore couverts) ;
--   * les sommes dues hors échéancier (sans date limite, ou dont la date est atteinte) ;
--   * les bulletins précédents encore impayés hors échéancier.
-- Ce qui est déjà prévu dans une collecte en cours n'est pas compté deux fois.
-- Le détail est figé dans le bulletin (snapshot.aRegler) et affiché sur l'avis.
-- La collecte du convoyeur porte sur le total ; à la réception du dépôt, la somme est
-- répartie dans l'ordre : impôt de la semaine, puis chaque ligne (convoy_orders.allocations).

alter table public.convoy_orders add column if not exists allocations jsonb not null default '[]'::jsonb;

-- Montant d'un bulletin ou d'une somme due déjà prévu dans une collecte pas encore encaissée.
create or replace function private.collect_pending(p_assessment uuid, p_penalty uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(x.amount), 0)::bigint from (
    select (al ->> 'amount')::bigint as amount
    from public.convoy_orders o cross join lateral jsonb_array_elements(o.allocations) al
    where o.direction = 'recuperer' and o.status in ('a_planifier', 'planifie', 'effectue')
      and not exists (select 1 from public.company_payments pay where pay.idempotency_key like 'convoy-' || o.id || '%')
      and ((p_assessment is not null and al ->> 'assessment_id' = p_assessment::text)
        or (p_penalty is not null and al ->> 'penalty_id' = p_penalty::text))
    union all
    -- Collectes créées avant la répartition : tout le montant porte sur le bulletin.
    select o.amount from public.convoy_orders o
    where p_assessment is not null and o.assessment_id = p_assessment and o.allocations = '[]'::jsonb
      and o.direction = 'recuperer' and o.status in ('a_planifier', 'planifie', 'effectue')
      and not exists (select 1 from public.company_payments pay where pay.idempotency_key like 'convoy-' || o.id || '%')
  ) x
$$;

-- Ce que l'entreprise doit régler en plus, au plus tard à p_until (hors bulletin p_exclude).
create or replace function private.amounts_to_settle(p_company uuid, p_until timestamptz, p_exclude uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := '[]'::jsonb; a record; pe record; pl record; it record; v_rest bigint; v_cover bigint; v_cum bigint; v_item bigint; v_label text;
begin
  -- Versements d'échéancier arrivés à échéance.
  for pl in select p.* from public.company_payment_plans p where p.company_id = p_company and p.cancelled_at is null loop
    if pl.assessment_id is not null then
      continue when not exists (select 1 from public.tax_assessments where id = pl.assessment_id and status = 'a_payer');
      select 'Échéancier du bulletin ' || ref into v_label from public.tax_assessments where id = pl.assessment_id;
      v_cover := (select coalesce(sum(amount), 0) from public.company_payments where assessment_id = pl.assessment_id) - pl.paid_before
        + private.collect_pending(pl.assessment_id, null);
    else
      continue when not exists (select 1 from public.company_penalties where id = pl.penalty_id and status = 'due');
      select 'Échéancier — ' || coalesce(label, reason) into v_label from public.company_penalties where id = pl.penalty_id;
      v_cover := (select coalesce(sum(amount), 0) from public.company_payments where penalty_id = pl.penalty_id) - pl.paid_before
        + private.collect_pending(null, pl.penalty_id);
    end if;
    v_cum := 0;
    for it in select * from public.company_payment_plan_items where plan_id = pl.id order by rank loop
      v_cum := v_cum + it.amount;
      exit when it.due_at > p_until;
      v_item := least(it.amount, greatest(0, v_cum - greatest(v_cover, 0)));
      if v_item > 0 then
        r := r || jsonb_build_object('type', 'echeance', 'assessment_id', pl.assessment_id, 'penalty_id', pl.penalty_id, 'plan_id', pl.id,
          'rank', it.rank, 'sur', (select count(*) from public.company_payment_plan_items where plan_id = pl.id),
          'label', v_label || ', versement ' || it.rank, 'due_at', it.due_at, 'amount', v_item);
      end if;
    end loop;
  end loop;
  -- Sommes dues hors échéancier.
  for pe in select * from public.company_penalties p where p.company_id = p_company and p.status = 'due'
      and (p.due_at is null or p.due_at <= p_until)
      and not exists (select 1 from public.company_payment_plans x where x.penalty_id = p.id and x.cancelled_at is null)
      order by coalesce(p.due_at, p.created_at) loop
    v_rest := pe.amount - (select coalesce(sum(amount), 0) from public.company_payments where penalty_id = pe.id) - private.collect_pending(null, pe.id);
    if v_rest > 0 then
      r := r || jsonb_build_object('type', 'somme', 'penalty_id', pe.id, 'label', coalesce(pe.label, pe.reason), 'kind', pe.kind,
        'due_at', pe.due_at, 'amount', v_rest);
    end if;
  end loop;
  -- Bulletins précédents impayés hors échéancier.
  for a in select t.*, d.period from public.tax_assessments t left join public.tax_declarations d on d.id = t.declaration_id
      where t.company_id = p_company and t.status = 'a_payer' and t.id is distinct from p_exclude and t.amount > 0
      and not exists (select 1 from public.company_payment_plans x where x.assessment_id = t.id and x.cancelled_at is null)
      order by t.issued_at loop
    v_rest := a.amount - (select coalesce(sum(amount), 0) from public.company_payments where assessment_id = a.id) - private.collect_pending(a.id, null);
    if v_rest > 0 then
      r := r || jsonb_build_object('type', 'bulletin', 'assessment_id', a.id, 'label', 'Bulletin ' || a.ref || coalesce(' (' || a.period || ')', '') || ' impayé',
        'due_at', a.due_at, 'amount', v_rest);
    end if;
  end loop;
  return r;
end $$;

-- Figé à l'émission : impôt de la semaine + autres sommes = total à régler.
create or replace function private.assessment_a_regler() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_autres jsonb; v_sum bigint;
begin
  if new.status <> 'a_payer' or new.issued_at < now() - interval '7 days' then return new; end if;
  if current_setting('app.late_waiver', true) = 'on' and new.snapshot ? 'aRegler' then
    v_autres := coalesce(new.snapshot -> 'aRegler' -> 'autres', '[]'::jsonb);   -- nouvelle version : mêmes autres sommes
  else
    v_autres := private.amounts_to_settle(new.company_id, new.due_at, new.id);
  end if;
  select coalesce(sum((x ->> 'amount')::bigint), 0) into v_sum from jsonb_array_elements(v_autres) x;
  new.snapshot := coalesce(new.snapshot, '{}'::jsonb) || jsonb_build_object('aRegler', jsonb_build_object(
    'impot', greatest(new.amount, 0), 'autres', v_autres, 'autresTotal', v_sum, 'total', greatest(new.amount, 0) + v_sum, 'avant', new.due_at));
  return new;
end $$;
drop trigger if exists tax_assessments_zz_a_regler on public.tax_assessments;
-- Nommé pour passer après tax_assessments_due (les triggers BEFORE s'exécutent par ordre alphabétique).
create trigger tax_assessments_zz_a_regler before insert on public.tax_assessments for each row execute function private.assessment_a_regler();

-- Libellé de collecte (≤ 300 caractères).
create or replace function private.collect_label(p_ref text, p_autres jsonb) returns text language sql immutable set search_path = '' as $$
  select left(coalesce(nullif(concat_ws(' + ', case when p_ref is not null then 'Bulletin d''imposition ' || p_ref end,
    (select string_agg(x ->> 'label', ' + ') from jsonb_array_elements(p_autres) x)), ''), 'Sommes dues'), 300)
$$;

create or replace function private.ev_assessment_convoy() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_convoy uuid; o record; v_reason text; v_autres jsonb; v_sum bigint; v_id uuid; v_alloc jsonb;
begin
  if current_setting('app.late_waiver', true) = 'on' then return new; end if;
  if tg_op = 'INSERT' then
    if new.issued_at < now() - interval '7 days' then return new; end if;  -- historique importé
    v_convoy := private.convoy_route(new.company_id);
    if v_convoy is null then return new; end if;
    v_autres := case when new.status = 'a_payer' then coalesce(new.snapshot -> 'aRegler' -> 'autres', '[]'::jsonb) else '[]'::jsonb end;
    select coalesce(sum((x ->> 'amount')::bigint), 0) into v_sum from jsonb_array_elements(v_autres) x;
    v_alloc := (select coalesce(jsonb_agg(jsonb_build_object('type', x ->> 'type', 'assessment_id', x -> 'assessment_id', 'penalty_id', x -> 'penalty_id',
      'label', x ->> 'label', 'amount', (x ->> 'amount')::bigint)), '[]'::jsonb) from jsonb_array_elements(v_autres) x);
    if new.amount > 0 and new.status = 'a_payer' then
      v_id := private.convoy_order_new(new.company_id, v_convoy, 'recuperer', new.amount + v_sum, private.collect_label(new.ref, v_autres), new.id);
      update public.convoy_orders set allocations = jsonb_build_array(jsonb_build_object('type', 'impot', 'assessment_id', new.id,
        'label', 'Impôt de la semaine (bulletin ' || new.ref || ')', 'amount', new.amount)) || v_alloc where id = v_id;
    else
      if new.amount < 0 then
        perform private.convoy_order_new(new.company_id, v_convoy, 'remettre', -new.amount, 'Trop-perçu du bulletin ' || new.ref, new.id);
      end if;
      if v_sum > 0 then   -- rien à payer cette semaine, mais d'autres sommes arrivent à échéance
        v_id := private.convoy_order_new(new.company_id, v_convoy, 'recuperer', v_sum, private.collect_label(null, v_autres), null);
        update public.convoy_orders set allocations = v_alloc where id = v_id;
      end if;
    end if;
  elsif new.status is distinct from old.status and new.status in ('payee', 'annulee', 'remplacee') then
    v_reason := case new.status when 'payee' then 'Bulletin payé directement aux Finances publiques'
      when 'remplacee' then 'Bulletin remplacé (déclaration rectificative)' else 'Bulletin annulé' end;
    perform private.collect_remove(new.id, null, v_reason);
  end if;
  return new;
end $$;

-- Dépôt réceptionné : chaque collecte est répartie sur ses lignes (impôt, échéances, sommes dues).
create or replace function public.convoy_deposit_receive(p_deposit uuid, p_amount bigint, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.convoy_deposits; o record; v_name text := private.actor_name(); v_left bigint; v_part bigint; al jsonb; i int; v_due bigint; v_paid bigint;
  v_allocs jsonb; v_aid uuid; v_pid uuid;
begin
  perform private.require_perm('convoy.manage');
  select * into d from public.convoy_deposits where id = p_deposit for update;
  if d.id is null or d.status <> 'prevu' then raise exception 'Dépôt introuvable ou déjà réceptionné' using errcode = 'P0002'; end if;
  if p_amount is null or p_amount < 0 then raise exception 'Montant reçu invalide' using errcode = '22023'; end if;
  if p_amount <> d.net and coalesce(trim(p_note), '') = '' then
    raise exception 'Le montant reçu diffère du montant attendu : expliquez l’écart' using errcode = '22023';
  end if;
  update public.convoy_deposits set status = case when p_amount = d.net then 'recu' else 'ecart' end, received_at = now(),
    received_amount = p_amount, received_note = nullif(trim(p_note), ''), received_by = auth.uid(), received_by_name = v_name
  where id = d.id;
  -- Les sommes collectées sont enregistrées comme paiements des entreprises, à la date du passage.
  for o in select * from public.convoy_orders where deposit_id = d.id and direction = 'recuperer' and passage_amount > 0 loop
    v_allocs := case when o.allocations = '[]'::jsonb
      then jsonb_build_array(jsonb_build_object('assessment_id', o.assessment_id, 'amount', o.amount)) else o.allocations end;
    v_left := o.passage_amount; i := 0;
    for al in select * from jsonb_array_elements(v_allocs) loop
      i := i + 1;
      -- Dernière ligne : reçoit aussi un éventuel surplus.
      v_part := case when i = jsonb_array_length(v_allocs) then v_left else least(v_left, (al ->> 'amount')::bigint) end;
      continue when v_part <= 0;
      v_left := v_left - v_part;
      v_aid := nullif(al ->> 'assessment_id', '')::uuid; v_pid := nullif(al ->> 'penalty_id', '')::uuid;
      -- Bulletin remplacé depuis (rectificative) : le paiement va à la version en vigueur.
      if v_aid is not null and not exists (select 1 from public.tax_assessments where id = v_aid and company_id = o.company_id and status = 'a_payer') then
        v_aid := (select t.id from public.tax_assessments t where t.declaration_id = (select declaration_id from public.tax_assessments where id = v_aid)
          and t.company_id = o.company_id and t.status = 'a_payer' limit 1);
      end if;
      if v_pid is not null and not exists (select 1 from public.company_penalties where id = v_pid and company_id = o.company_id and status = 'due') then
        v_pid := null;
      end if;
      insert into public.company_payments(company_id, assessment_id, penalty_id, amount, paid_at, method, note, recorded_by, recorded_by_name, idempotency_key)
      values (o.company_id, v_aid, v_pid, v_part, o.passage_at, 'convoyeur',
        'Collecte ' || o.ref || ' — dépôt ' || d.ref || coalesce(' — ' || (al ->> 'label'), ''), auth.uid(), v_name,
        case when i = 1 then 'convoy-' || o.id else 'convoy-' || o.id || '-' || i end)
      on conflict (idempotency_key) do nothing;
      if v_aid is not null then
        select amount into v_due from public.tax_assessments where id = v_aid for update;
        select coalesce(sum(amount), 0) into v_paid from public.company_payments where assessment_id = v_aid;
        if v_paid >= v_due then update public.tax_assessments set status = 'payee', paid_at = o.passage_at where id = v_aid and status = 'a_payer'; end if;
      elsif v_pid is not null then
        select amount into v_due from public.company_penalties where id = v_pid for update;
        select coalesce(sum(amount), 0) into v_paid from public.company_payments where penalty_id = v_pid;
        if v_paid >= v_due then update public.company_penalties set status = 'payee', paid_at = o.passage_at where id = v_pid and status = 'due'; end if;
      end if;
    end loop;
    perform private.convoy_log(o.id, 'Fonds déposés à la Préfecture', d.ref);
    perform private.notify_company(o.company_id, 'fiscalite', 'Paiement enregistré : ' || private.euro(o.passage_amount) || ' collectés par le convoyeur',
      '/entreprise/' || o.company_id, 'normal', 'convoy-paid-' || o.id);
  end loop;
  perform private.notify_company(d.convoy_id, 'fiscalite', 'Dépôt ' || d.ref || ' réceptionné par la Préfecture : ' || private.euro(p_amount),
    '/convoyage/' || d.convoy_id || '?onglet=depots', 'normal', 'convoy-recv-' || d.id);
  perform private.audit('convoy_deposit_receive', 'convoy_deposits', d.id::text, null,
    jsonb_build_object('attendu', d.net, 'recu', p_amount), 'fiscalite', p_note);
end $$;

-- Dispense de majoration : la collecte garde ses autres sommes, seul l'impôt change.
create or replace function public.declaration_waive_late(p_declaration uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d public.tax_declarations; a public.tax_assessments; v_new uuid; v_total bigint; v_paid bigint := 0; v_status text;
  v_name text := private.actor_name(); v_company text; o record; v_extra bigint; v_new_ref text;
begin
  perform private.require_perm('finance.declarations');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Un motif est obligatoire' using errcode = '22023'; end if;
  select * into d from public.tax_declarations where id = p_declaration for update;
  if d.id is null then raise exception 'Déclaration introuvable' using errcode = 'P0002'; end if;
  if d.status not in ('submitted', 'validated') then raise exception 'Cette déclaration n’est plus en vigueur' using errcode = '22023'; end if;
  if d.majoration <= 0 then raise exception 'Aucune majoration de retard sur cette déclaration' using errcode = '22023'; end if;
  if d.status = 'validated' then
    select * into a from public.tax_assessments where declaration_id = d.id and status in ('a_payer', 'payee') for update;
    if a.status = 'payee' then
      raise exception 'Le bulletin est déjà payé : la majoration ne peut plus être dispensée (enregistrez un remboursement si besoin)' using errcode = '22023';
    end if;
  end if;

  v_total := d.total - d.majoration;
  perform set_config('app.late_waiver', 'on', true);
  update public.tax_declarations set majoration = 0, maj_pct = 0, total = v_total,
    late_waived_amount = d.majoration, late_waived_at = now(), late_waived_by = auth.uid(), late_waived_by_name = v_name,
    late_waived_reason = trim(p_reason)
  where id = d.id;

  if a.id is not null then
    select coalesce(sum(amount), 0) into v_paid from public.company_payments where assessment_id = a.id;
    v_status := case when v_total <= 0 or v_paid >= v_total then 'payee' else 'a_payer' end;
    update public.tax_assessments set status = 'remplacee' where id = a.id;
    insert into public.tax_assessments(ref, company_id, declaration_id, version, supersedes_id, amount, due_at, snapshot, issued_by, status, paid_at)
    values (private.new_ref('BI'), a.company_id, d.id, a.version + 1, a.id, v_total, a.due_at,
      a.snapshot || jsonb_build_object('declaration', (select to_jsonb(x) - 'legacy' from public.tax_declarations x where x.id = d.id),
        'issuedAt', now(), 'dispenseRetard', jsonb_build_object('montant', d.majoration, 'motif', trim(p_reason), 'par', v_name, 'bulletinRemplace', a.ref)),
      auth.uid(), v_status, case when v_status = 'payee' then now() end)
    returning id, ref into v_new, v_new_ref;
    -- Les paiements déjà reçus restent acquis sur la nouvelle version.
    update public.company_payments set assessment_id = v_new where assessment_id = a.id;
    -- Collecte du convoyeur : impôt ajusté, autres sommes conservées (ou annulée si plus rien n'est dû).
    for o in select * from public.convoy_orders where assessment_id = a.id loop
      v_extra := (select coalesce(sum((x ->> 'amount')::bigint), 0) from jsonb_array_elements(o.allocations) x where x ->> 'type' is distinct from 'impot');
      if o.status in ('a_planifier', 'planifie') and (v_status = 'a_payer' or v_extra > 0) then
        update public.convoy_orders set assessment_id = v_new, amount = greatest(v_total - v_paid, 0) + v_extra,
          label = private.collect_label(v_new_ref, (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(o.allocations) x where x ->> 'type' is distinct from 'impot')),
          allocations = case when v_status = 'a_payer' then jsonb_build_array(jsonb_build_object('type', 'impot', 'assessment_id', v_new,
              'label', 'Impôt de la semaine (bulletin ' || v_new_ref || ')', 'amount', v_total - v_paid)) else '[]'::jsonb end
            || (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(o.allocations) x where x ->> 'type' is distinct from 'impot')
        where id = o.id;
        perform private.convoy_log(o.id, 'Montant ajusté : ' || private.euro(greatest(v_total - v_paid, 0) + v_extra) || ' (majoration de retard dispensée)', p_reason);
        perform private.notify_company(o.convoy_id, 'fiscalite', 'Collecte ' || o.ref || ' : nouveau montant ' || private.euro(greatest(v_total - v_paid, 0) + v_extra) || ' (majoration dispensée)',
          '/convoyage/' || o.convoy_id, 'normal', null);
      elsif o.status in ('a_planifier', 'planifie') then
        update public.convoy_orders set status = 'annule', cancel_reason = 'Plus rien à payer après dispense de la majoration' where id = o.id;
        perform private.convoy_log(o.id, 'Ordre annulé', 'Plus rien à payer après dispense de la majoration');
        perform private.notify_company(o.convoy_id, 'fiscalite', 'Collecte annulée : ' || o.ref || ' — majoration dispensée, plus rien à payer',
          '/convoyage/' || o.convoy_id, 'normal', null);
      else
        update public.convoy_orders set assessment_id = v_new,
          allocations = (select coalesce(jsonb_agg(case when x ->> 'type' = 'impot' then jsonb_set(x, '{assessment_id}', to_jsonb(v_new)) else x end), '[]'::jsonb)
            from jsonb_array_elements(o.allocations) x)
        where id = o.id;
      end if;
    end loop;
  end if;
  perform set_config('app.late_waiver', '', true);

  perform private.audit('declaration_waive_late', 'tax_declarations', d.id::text,
    jsonb_build_object('majoration', d.majoration, 'maj_pct', d.maj_pct, 'total', d.total, 'bulletin', a.ref),
    jsonb_build_object('majoration', 0, 'total', v_total, 'bulletin', v_new), 'fiscalite', p_reason);
  select name into v_company from public.companies where id = d.company_id;
  perform private.notify_company(d.company_id, 'fiscalite',
    'Majoration de retard dispensée (' || d.period || ') : ' || private.euro(d.majoration) || ' en moins'
    || case when v_new is not null then ' — nouveau bulletin émis' else '' end,
    '/entreprise/' || d.company_id || case when v_new is not null then '?onglet=bulletins' else '?onglet=declarations' end, 'high', 'late-waiver-' || d.id);
  return jsonb_build_object('majoration', d.majoration, 'total', v_total, 'assessment', v_new);
end $$;

-- Ce qui reste à régler aujourd'hui (pour l'espace entreprise).
create or replace function public.company_amounts_to_settle(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read_company(p_company) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  return private.amounts_to_settle(p_company, now() + interval '7 days', null);
end $$;

revoke all on function private.collect_pending(uuid, uuid), private.amounts_to_settle(uuid, timestamptz, uuid), private.assessment_a_regler(),
  private.collect_label(text, jsonb), public.company_amounts_to_settle(uuid) from public, anon;
grant execute on function public.company_amounts_to_settle(uuid) to authenticated;

-- Retire un bulletin ou une somme due des collectes en attente (payé au guichet, annulé,
-- remplacé, échéancier accordé). La collecte est annulée s'il ne lui reste plus rien.
create or replace function private.collect_remove(p_assessment uuid, p_penalty uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare o record; v_keep jsonb; v_amount bigint;
begin
  for o in select * from public.convoy_orders c where c.direction = 'recuperer' and c.status in ('a_planifier', 'planifie')
      and (exists (select 1 from jsonb_array_elements(c.allocations) x
             where (p_assessment is not null and x ->> 'assessment_id' = p_assessment::text)
                or (p_penalty is not null and x ->> 'penalty_id' = p_penalty::text))
        or (c.allocations = '[]'::jsonb and p_assessment is not null and c.assessment_id = p_assessment)) loop
    select coalesce(jsonb_agg(x), '[]'::jsonb) into v_keep from jsonb_array_elements(o.allocations) x
    where not coalesce((p_assessment is not null and x ->> 'assessment_id' = p_assessment::text)
            or (p_penalty is not null and x ->> 'penalty_id' = p_penalty::text), false);
    select coalesce(sum((x ->> 'amount')::bigint), 0) into v_amount from jsonb_array_elements(v_keep) x;
    if v_amount <= 0 then
      update public.convoy_orders set status = 'annule', cancel_reason = p_reason where id = o.id;
      perform private.convoy_log(o.id, 'Ordre annulé', p_reason);
      perform private.notify_company(o.convoy_id, 'fiscalite', 'Collecte annulée : ' || o.ref || ' — ' || p_reason, '/convoyage/' || o.convoy_id, 'normal', null);
    else
      update public.convoy_orders set allocations = v_keep, amount = v_amount, label = private.collect_label(null, v_keep) where id = o.id;
      perform private.convoy_log(o.id, 'Montant ajusté : ' || private.euro(v_amount), p_reason);
      perform private.notify_company(o.convoy_id, 'fiscalite', 'Collecte ' || o.ref || ' : nouveau montant ' || private.euro(v_amount) || ' — ' || p_reason,
        '/convoyage/' || o.convoy_id, 'normal', null);
    end if;
  end loop;
end $$;

-- Échéancier accordé : la collecte en attente ne reprend plus ce montant en une fois
-- (les versements seront ajoutés aux prochains bulletins, à leur échéance).
create or replace function private.plan_adjust_collect() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.collect_remove(new.assessment_id, new.penalty_id, 'Échéancier accordé : versements collectés à leur échéance');
  return new;
end $$;
drop trigger if exists company_payment_plans_collect on public.company_payment_plans;
create trigger company_payment_plans_collect after insert on public.company_payment_plans for each row execute function private.plan_adjust_collect();

-- Somme due payée au guichet ou annulée : retirée des collectes en attente.
create or replace function private.penalty_adjust_collect() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status and new.status <> 'due' then
    perform private.collect_remove(null, new.id, case new.status when 'payee' then 'Somme due déjà réglée' else 'Somme due annulée' end);
  end if;
  return new;
end $$;
drop trigger if exists company_penalties_collect on public.company_penalties;
create trigger company_penalties_collect after update of status on public.company_penalties for each row execute function private.penalty_adjust_collect();
revoke all on function private.plan_adjust_collect(), private.penalty_adjust_collect(), private.collect_remove(uuid, uuid, text) from public, anon;

-- Message Discord de l'avis : le total à régler (impôt + autres sommes) quand il y en a.
create or replace function private.assessment_discord(p_id uuid, p_path text)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.tax_assessments; e public.notification_events; v_name text; v_period text; v_msg text; v_local timestamp; v_total bigint;
begin
  select * into a from public.tax_assessments where id = p_id for update;
  if a.id is null or a.discord_sent then return; end if;
  update public.tax_assessments set discord_sent = true where id = a.id;
  select * into e from public.notification_events where code = 'bulletin_emis';
  if e.code is not null and not e.enabled then return; end if;
  v_name := coalesce(a.snapshot -> 'company' ->> 'name', (select name from public.companies where id = a.company_id));
  v_period := a.snapshot -> 'declaration' ->> 'period';
  v_local := a.due_at at time zone 'Europe/Paris';
  v_total := coalesce((a.snapshot -> 'aRegler' ->> 'total')::bigint, greatest(a.amount, 0));
  v_msg := case when a.status = 'payee' or a.amount <= 0
    then 'Votre avis d''imposition ' || coalesce(v_period, '') || ' est disponible : rien à régler.'
    else 'Votre avis d''imposition ' || coalesce(v_period, '') || ' est disponible : à régler au plus tard le '
      || (array['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'])[extract(dow from v_local)::int + 1]
      || ' ' || to_char(v_local, 'DD/MM/YYYY') || ' à ' || to_char(v_local, 'HH24"h"MI') || ' (heure de Paris).' end
    || case when a.status = 'a_payer' and v_total > greatest(a.amount, 0)
      then ' Total à régler avec les autres sommes arrivées à échéance : ' || private.euro(v_total) || '.' else '' end;
  insert into public.discord_outbox(event_type, idempotency_key, company_id, message, link, payload)
  values ('bulletin_emis', 'assessment-' || a.id, a.company_id, v_msg, '/entreprise/' || a.company_id || '?onglet=bulletins',
    jsonb_build_object('message', v_msg, 'entreprise', v_name, 'montant', private.euro(case when a.status = 'a_payer' then v_total else a.amount end), 'ref', a.ref)
      || case when p_path is not null and coalesce(e.attach_document, true)
           then jsonb_build_object('attachment', jsonb_build_object('bucket', 'company-files', 'path', p_path, 'name', a.ref || '.png')) else '{}'::jsonb end)
  on conflict (idempotency_key) do nothing;
end $$;
