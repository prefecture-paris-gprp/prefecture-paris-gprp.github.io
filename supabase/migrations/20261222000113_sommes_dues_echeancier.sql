-- Sommes dues et échéanciers de paiement.
--
-- 1. Sommes dues : les « pénalités » deviennent des sommes dues de toute nature
--    (redevance, rappel d'impôt, frais de dossier, amende…), avec un libellé et une
--    date d'échéance facultative. Elles se règlent comme avant (payment_record).
-- 2. Échéancier : un bulletin d'imposition ou une somme due peut être découpé en
--    plusieurs versements datés. Les paiements restent rattachés au bulletin ou à la
--    somme due ; ils couvrent les échéances dans l'ordre. L'état des échéances est
--    calculé à la lecture (company_payment_plans), jamais stocké.

-- ── Sommes dues ──────────────────────────────────────────────────────────────
alter table public.company_penalties add column if not exists label text;
alter table public.company_penalties add column if not exists due_at timestamptz;
alter table public.company_penalties drop constraint if exists company_penalties_kind_check;
alter table public.company_penalties add constraint company_penalties_kind_check
  check (kind in ('retard', 'convocation', 'majoration', 'amende', 'autre', 'redressement', 'redevance', 'rappel', 'frais'));
alter table public.company_penalties drop constraint if exists company_penalties_label_check;
alter table public.company_penalties add constraint company_penalties_label_check check (label is null or length(label) between 2 and 80);

-- Fin de journée (23 h 59, heure de Paris) d'une date.
create or replace function private.paris_end_of_day(p date) returns timestamptz
language sql immutable set search_path = '' as $$ select (p + time '23:59') at time zone 'Europe/Paris' $$;

create or replace function public.company_due_create(p_company uuid, p_kind text, p_label text, p_amount bigint, p_due date,
  p_declaration uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_label text := nullif(trim(coalesce(p_label, '')), ''); v_due timestamptz;
begin
  perform private.require_perm('finance.payments');
  if not exists (select 1 from public.companies where id = p_company) then raise exception 'Entreprise introuvable' using errcode = 'P0002'; end if;
  if p_kind is null or p_kind not in ('retard', 'convocation', 'majoration', 'amende', 'autre', 'redressement', 'redevance', 'rappel', 'frais') then
    raise exception 'Nature de la somme due invalide' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide' using errcode = '22023'; end if;
  if v_label is not null and length(v_label) not between 2 and 80 then raise exception 'Libellé de 2 à 80 caractères' using errcode = '22023'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  if p_declaration is not null and not exists (select 1 from public.tax_declarations where id = p_declaration and company_id = p_company) then
    raise exception 'Déclaration introuvable pour cette entreprise' using errcode = 'P0002';
  end if;
  if p_due is not null then
    v_due := private.paris_end_of_day(p_due);
    if v_due < now() then raise exception 'L’échéance doit être aujourd’hui ou plus tard' using errcode = '22023'; end if;
  end if;
  insert into public.company_penalties(company_id, declaration_id, kind, label, amount, reason, due_at, created_by)
  values (p_company, p_declaration, p_kind, v_label, p_amount, trim(p_reason), v_due, auth.uid()) returning id into v_id;
  perform private.audit('due_create', 'company_penalties', v_id::text, null,
    jsonb_build_object('amount', p_amount, 'kind', p_kind, 'label', v_label, 'due', v_due), 'fiscalite', p_reason);
  perform private.enqueue_discord('penalite', 'penalty-' || v_id, p_company,
    'Somme due : ' || coalesce(v_label, trim(p_reason)) || ' — ' || private.euro(p_amount)
      || coalesce(', à régler avant le ' || to_char(v_due at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI'), '') || '.',
    '/entreprise/' || p_company || '?onglet=bulletins');
  return v_id;
end $$;

-- ── Échéanciers ──────────────────────────────────────────────────────────────
create table public.company_payment_plans (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  assessment_id uuid references public.tax_assessments(id) on delete cascade,
  penalty_id uuid references public.company_penalties(id) on delete cascade,
  total bigint not null check (total > 0),
  -- Déjà payé sur le bulletin / la somme avant l'échéancier (non réparti).
  paid_before bigint not null default 0 check (paid_before >= 0),
  reason text not null,
  created_by uuid references public.profiles(id),
  created_by_name text,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz, cancelled_by uuid references public.profiles(id), cancel_reason text,
  check ((assessment_id is null) <> (penalty_id is null))
);
create unique index company_payment_plans_assess_uq on public.company_payment_plans(assessment_id) where cancelled_at is null and assessment_id is not null;
create unique index company_payment_plans_penalty_uq on public.company_payment_plans(penalty_id) where cancelled_at is null and penalty_id is not null;
create index company_payment_plans_company_idx on public.company_payment_plans(company_id, created_at desc);

create table public.company_payment_plan_items (
  id bigint generated always as identity primary key,
  plan_id uuid not null references public.company_payment_plans(id) on delete cascade,
  rank int not null check (rank >= 1),
  due_at timestamptz not null,
  amount bigint not null check (amount > 0),
  unique (plan_id, rank)
);

alter table public.company_payment_plans enable row level security;
alter table public.company_payment_plan_items enable row level security;
create policy payment_plans_read on public.company_payment_plans for select to authenticated using (private.can_read_company(company_id));
create policy payment_plan_items_read on public.company_payment_plan_items for select to authenticated
  using (exists (select 1 from public.company_payment_plans p where p.id = plan_id and private.can_read_company(p.company_id)));
revoke all on public.company_payment_plans, public.company_payment_plan_items from anon, authenticated;
grant select on public.company_payment_plans, public.company_payment_plan_items to authenticated;

-- Montant dû et déjà payé d'un bulletin ou d'une somme due payable.
create or replace function private.payable_state(p_company uuid, p_assessment uuid, p_penalty uuid, out due bigint, out paid bigint, out label text)
language plpgsql set search_path = '' as $$
begin
  if p_assessment is not null then
    select a.amount, 'bulletin ' || a.ref into due, label from public.tax_assessments a
    where a.id = p_assessment and a.company_id = p_company and a.status = 'a_payer' for update;
    select coalesce(sum(amount), 0) into paid from public.company_payments where assessment_id = p_assessment;
  else
    select p.amount, coalesce(p.label, p.reason) into due, label from public.company_penalties p
    where p.id = p_penalty and p.company_id = p_company and p.status = 'due' for update;
    select coalesce(sum(amount), 0) into paid from public.company_payments where penalty_id = p_penalty;
  end if;
end $$;

create or replace function public.payment_plan_create(p_company uuid, p_assessment uuid, p_penalty uuid, p_items jsonb, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s record; v_id uuid; v_rest bigint; v_sum bigint := 0; v_n int; it jsonb; i int := 0; v_prev date; v_d date; v_a bigint;
  v_first timestamptz;
begin
  perform private.require_perm('finance.payments');
  if (p_assessment is null) = (p_penalty is null) then raise exception 'Choisissez un bulletin ou une somme due' using errcode = '22023'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  s := private.payable_state(p_company, p_assessment, p_penalty);
  if s.due is null then raise exception 'Bulletin ou somme introuvable, ou déjà réglé' using errcode = 'P0002'; end if;
  v_rest := s.due - s.paid;
  if v_rest <= 0 then raise exception 'Rien à étaler : le montant est déjà réglé' using errcode = '22023'; end if;
  if exists (select 1 from public.company_payment_plans where cancelled_at is null
      and (assessment_id = p_assessment or penalty_id = p_penalty)) then
    raise exception 'Un échéancier est déjà en cours : annulez-le d’abord' using errcode = '23505';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Échéances attendues' using errcode = '22023'; end if;
  v_n := jsonb_array_length(p_items);
  if v_n < 2 or v_n > 52 then raise exception 'Un échéancier compte de 2 à 52 échéances' using errcode = '22023'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    begin
      v_d := (it ->> 'date')::date; v_a := (it ->> 'amount')::bigint;
    exception when others then
      raise exception 'Échéance % : date ou montant invalide', i using errcode = '22023';
    end;
    if v_d is null or v_a is null or v_a <= 0 then raise exception 'Échéance % : date et montant positif requis', i using errcode = '22023'; end if;
    if (it ->> 'amount')::numeric <> v_a then raise exception 'Échéance % : montant entier attendu', i using errcode = '22023'; end if;
    if v_prev is not null and v_d <= v_prev then raise exception 'Échéance % : les dates doivent se suivre', i using errcode = '22023'; end if;
    if i = 1 and private.paris_end_of_day(v_d) < now() then raise exception 'La première échéance doit être aujourd’hui ou plus tard' using errcode = '22023'; end if;
    v_prev := v_d; v_sum := v_sum + v_a;
  end loop;
  if v_sum <> v_rest then
    raise exception 'Le total des échéances (%) doit être égal au reste à payer (%)', private.euro(v_sum), private.euro(v_rest) using errcode = '22023';
  end if;

  insert into public.company_payment_plans(company_id, assessment_id, penalty_id, total, paid_before, reason, created_by, created_by_name)
  values (p_company, p_assessment, p_penalty, v_rest, s.paid, trim(p_reason), auth.uid(), (select rp_name from public.profiles where id = auth.uid()))
  returning id into v_id;
  insert into public.company_payment_plan_items(plan_id, rank, due_at, amount)
  select v_id, x.ord, private.paris_end_of_day((x.e ->> 'date')::date), (x.e ->> 'amount')::bigint
  from jsonb_array_elements(p_items) with ordinality x(e, ord);
  select min(due_at) into v_first from public.company_payment_plan_items where plan_id = v_id;

  perform private.audit('payment_plan_create', 'company_payment_plans', v_id::text, null,
    jsonb_build_object('company', p_company, 'assessment', p_assessment, 'penalty', p_penalty, 'total', v_rest, 'echeances', v_n), 'fiscalite', p_reason);
  perform private.enqueue_discord('penalite', 'plan-' || v_id, p_company,
    'Échéancier accordé pour ' || s.label || ' : ' || private.euro(v_rest) || ' en ' || v_n || ' versements, premier versement avant le '
      || to_char(v_first at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI') || '.',
    '/entreprise/' || p_company || '?onglet=bulletins');
  return v_id;
end $$;

create or replace function public.payment_plan_cancel(p_plan uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_perm('finance.payments');
  if coalesce(trim(p_reason), '') = '' then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.company_payment_plans set cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = trim(p_reason)
  where id = p_plan and cancelled_at is null;
  if not found then raise exception 'Échéancier introuvable ou déjà annulé' using errcode = 'P0002'; end if;
  perform private.audit('payment_plan_cancel', 'company_payment_plans', p_plan::text, null, null, 'fiscalite', p_reason);
end $$;

-- Échéanciers d'une entreprise avec l'état de chaque échéance (paiements imputés dans l'ordre).
create or replace function public.company_payment_plans(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb := '[]'::jsonb; p public.company_payment_plans; v_paid bigint; v_cover bigint; v_cum bigint; v_items jsonb;
  v_target_status text; v_label text; v_state text; it public.company_payment_plan_items; v_item_state text; v_next jsonb; v_late bigint;
begin
  if not private.can_read_company(p_company) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  for p in select * from public.company_payment_plans where company_id = p_company order by created_at desc, id loop
    if p.assessment_id is not null then
      select a.status, 'Bulletin ' || a.ref || coalesce(' — ' || d.period, '') into v_target_status, v_label
      from public.tax_assessments a left join public.tax_declarations d on d.id = a.declaration_id where a.id = p.assessment_id;
      select coalesce(sum(amount), 0) into v_paid from public.company_payments where assessment_id = p.assessment_id;
      v_target_status := case v_target_status when 'a_payer' then 'due' when 'payee' then 'payee' else 'annulee' end;
    else
      select pe.status, coalesce(pe.label, pe.reason) into v_target_status, v_label from public.company_penalties pe where pe.id = p.penalty_id;
      select coalesce(sum(amount), 0) into v_paid from public.company_payments where penalty_id = p.penalty_id;
    end if;
    v_cover := greatest(v_paid - p.paid_before, 0);
    if v_target_status = 'payee' then v_cover := greatest(v_cover, p.total); end if;
    v_cum := 0; v_items := '[]'::jsonb; v_next := null; v_late := 0;
    for it in select * from public.company_payment_plan_items where plan_id = p.id order by rank loop
      v_cum := v_cum + it.amount;
      v_item_state := case
        when v_cover >= v_cum then 'payee'
        when p.cancelled_at is not null or v_target_status = 'annulee' then 'annulee'
        when it.due_at < now() then 'en_retard'
        when v_cover > v_cum - it.amount then 'partielle'
        else 'a_venir' end;
      if v_item_state = 'en_retard' then v_late := v_late + least(it.amount, v_cum - v_cover); end if;
      if v_next is null and v_item_state in ('a_venir', 'partielle', 'en_retard') then
        v_next := jsonb_build_object('rank', it.rank, 'due_at', it.due_at, 'reste', least(it.amount, v_cum - v_cover));
      end if;
      v_items := v_items || jsonb_build_object('rank', it.rank, 'due_at', it.due_at, 'amount', it.amount, 'state', v_item_state,
        'paye', greatest(0, least(it.amount, v_cover - (v_cum - it.amount))));
    end loop;
    v_state := case
      when p.cancelled_at is not null then 'annule'
      when v_target_status = 'payee' or v_cover >= p.total then 'termine'
      when v_target_status = 'annulee' then 'clos'
      when v_late > 0 then 'en_retard'
      else 'en_cours' end;
    r := r || jsonb_build_object('id', p.id, 'assessment_id', p.assessment_id, 'penalty_id', p.penalty_id, 'label', v_label,
      'total', p.total, 'paid_before', p.paid_before, 'paye', least(v_cover, p.total), 'reste', greatest(p.total - v_cover, 0),
      'state', v_state, 'late', v_late, 'next', v_next, 'reason', p.reason, 'created_at', p.created_at, 'created_by_name', p.created_by_name,
      'cancelled_at', p.cancelled_at, 'cancel_reason', p.cancel_reason, 'items', v_items);
  end loop;
  return r;
end $$;

revoke all on function public.company_due_create(uuid, text, text, bigint, date, uuid, text), public.payment_plan_create(uuid, uuid, uuid, jsonb, text),
  public.payment_plan_cancel(uuid, text), public.company_payment_plans(uuid), private.payable_state(uuid, uuid, uuid), private.paris_end_of_day(date) from public, anon;
grant execute on function public.company_due_create(uuid, text, text, bigint, date, uuid, text), public.payment_plan_create(uuid, uuid, uuid, jsonb, text),
  public.payment_plan_cancel(uuid, text), public.company_payment_plans(uuid) to authenticated;

-- ── Vue entreprise : le montant restant dû inclut les sommes dues ─────────────
create or replace function public.company_tax_overview(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.tax_rule_versions := private.current_tax_rules(); v_period text; v_exo jsonb; v_due bigint;
begin
  if not private.can_read_company(p_company) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  v_period := private.period_add(private.period_of(now()), -1);
  v_exo := private.exemption_for(p_company, v_period, r.params, false);
  -- Reste à payer : bulletins et sommes dues, moins les paiements partiels déjà reçus.
  select coalesce(sum(a.amount - coalesce((select sum(amount) from public.company_payments where assessment_id = a.id), 0)), 0) into v_due
  from public.tax_assessments a where a.company_id = p_company and a.status = 'a_payer';
  v_due := v_due + (select coalesce(sum(p.amount - coalesce((select sum(amount) from public.company_payments where penalty_id = p.id), 0)), 0)
    from public.company_penalties p where p.company_id = p_company and p.status = 'due');
  return jsonb_build_object(
    'period', v_period,
    'deadline', private.period_deadline(v_period, (r.params ->> 'delaiJours')::int),
    'declared', exists (select 1 from public.tax_declarations where company_id = p_company and period = v_period and status in ('submitted', 'validated'))
      or exists (select 1 from public.company_period_waivers where company_id = p_company and period = v_period and revoked_at is null),
    'waived', exists (select 1 from public.company_period_waivers where company_id = p_company and period = v_period and revoked_at is null),
    'exemption', v_exo,
    'rules', jsonb_build_object('version', r.version, 'baremeIS', r.params -> 'baremeIS', 'baremeCot', r.params -> 'baremeCot',
      'baremeCotBase', r.params ->> 'baremeCotBase', 'majoration', r.params -> 'majoration', 'delaiJours', r.params -> 'delaiJours',
      'delaiPaiementJours', r.params -> 'delaiPaiementJours',
      'autresImpots', coalesce((select jsonb_agg(x) from jsonb_array_elements(
        case when jsonb_typeof(r.params -> 'autresImpots') = 'array' then r.params -> 'autresImpots' else '[]'::jsonb end) x
        where coalesce((x ->> 'actif')::boolean, true)), '[]'::jsonb)),
    'amountDue', greatest(v_due, 0),
    'activeEmployees', (select count(*) from public.company_employees where company_id = p_company and left_at is null),
    'weeklyPayroll', (select coalesce(sum(weekly_salary), 0) from public.company_employees where company_id = p_company and left_at is null));
end $$;
