-- Associations : fonctionnement à la semaine (lundi 00h → dimanche 24h, heure de Paris)
-- et bulletin financier hebdomadaire émis pour chaque semaine écoulée.
--
-- Règles :
--  * une opération se saisit dans la semaine en cours (pas d'antidatage dans une semaine close) ;
--  * le bulletin d'une semaine est un instantané figé (jamais modifié ni supprimé) ;
--  * son contenu est déterminé par l'état des comptes à la fin de la semaine : il est identique
--    quel que soit le moment où il est émis ;
--  * une opération d'une semaine close annulée plus tard apparaît en « régularisation »
--    dans le bulletin de la semaine de l'annulation ; le solde de clôture d'une semaine est
--    toujours le solde d'ouverture de la suivante.

create or replace function private.assoc_week_start(p timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select date_trunc('week', p at time zone 'Europe/Paris') at time zone 'Europe/Paris'
$$;

-- Lundi suivant (robuste aux changements d'heure : on ne compte pas 7 × 24 h).
create or replace function private.assoc_next_week(p_start timestamptz) returns timestamptz
language sql immutable set search_path = '' as $$
  select private.assoc_week_start(p_start + interval '10 days')
$$;

create or replace function private.assoc_week_label(p_start timestamptz) returns text
language sql immutable set search_path = '' as $$
  select to_char(p_start at time zone 'Europe/Paris', 'IYYY-"S"IW')
$$;

create or replace function private.assoc_signed(p_kind text, p_amount bigint) returns bigint
language sql immutable set search_path = '' as $$
  select case when p_kind = 'depense' then -p_amount else p_amount end
$$;

-- Données d'une semaine, arrêtées à sa fin (ou à maintenant pour la semaine en cours).
create or replace function private.association_week(p_assoc uuid, p_start timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_end timestamptz := private.assoc_next_week(p_start);
  v_debut bigint; v_in bigint; v_out bigint; v_reg bigint;
  v_ops jsonb; v_regs jsonb; v_kinds jsonb; v_members jsonb;
begin
  select coalesce(sum(private.assoc_signed(kind, amount)), 0) into v_debut from public.association_entries
   where association_id = p_assoc and occurred_at < p_start and (cancelled_at is null or cancelled_at >= p_start);

  select coalesce(sum(amount) filter (where kind <> 'depense'), 0), coalesce(sum(amount) filter (where kind = 'depense'), 0)
    into v_in, v_out from public.association_entries
   where association_id = p_assoc and occurred_at >= p_start and occurred_at < v_end and (cancelled_at is null or cancelled_at >= v_end);

  select coalesce(-sum(private.assoc_signed(kind, amount)), 0),
         coalesce(jsonb_agg(jsonb_build_object('ref', ref, 'kind', kind, 'amount', amount, 'occurred_at', occurred_at, 'label', label,
           'cancelled_at', cancelled_at, 'cancel_reason', cancel_reason, 'cancelled_by_name', cancelled_by_name) order by cancelled_at), '[]')
    into v_reg, v_regs from public.association_entries
   where association_id = p_assoc and occurred_at < p_start and cancelled_at >= p_start and cancelled_at < v_end;

  select coalesce(jsonb_agg(jsonb_build_object('ref', ref, 'kind', kind, 'amount', amount, 'occurred_at', occurred_at, 'label', label,
           'counterparty', counterparty, 'created_by_name', created_by_name,
           'cancelled', cancelled_at is not null and cancelled_at < v_end, 'cancel_reason', case when cancelled_at < v_end then cancel_reason end)
           order by occurred_at, created_at), '[]')
    into v_ops from public.association_entries
   where association_id = p_assoc and occurred_at >= p_start and occurred_at < v_end;

  select coalesce(jsonb_object_agg(kind, jsonb_build_object('n', n, 'total', total)), '{}') into v_kinds from (
    select kind, count(*) n, sum(amount) total from public.association_entries
     where association_id = p_assoc and occurred_at >= p_start and occurred_at < v_end and (cancelled_at is null or cancelled_at >= v_end)
     group by kind) k;

  select jsonb_build_object(
    'actifs', count(*) filter (where joined_at < v_end and (left_at is null or left_at >= v_end)),
    'adhesions', count(*) filter (where joined_at >= p_start and joined_at < v_end),
    'sorties', count(*) filter (where left_at >= p_start and left_at < v_end))
    into v_members from public.association_members where association_id = p_assoc;

  return jsonb_build_object('period', private.assoc_week_label(p_start), 'period_start', p_start, 'period_end', v_end,
    'solde_debut', v_debut, 'entrees', v_in, 'depenses', v_out, 'regularisations', v_reg,
    'solde_fin', v_debut + v_in - v_out + v_reg,
    'operations', v_ops, 'regularisations_detail', v_regs, 'par_type', v_kinds, 'membres', v_members);
end $$;

create table public.association_bulletins (
  id uuid primary key default gen_random_uuid(),
  association_id uuid not null references public.associations(id) on delete cascade,
  ref text not null unique,
  period text not null check (period ~ '^\d{4}-S\d{2}$'),
  period_start timestamptz not null,
  period_end timestamptz not null,
  solde_debut bigint not null,
  entrees bigint not null,
  depenses bigint not null,
  regularisations bigint not null,
  solde_fin bigint not null,
  data jsonb not null,
  generated_at timestamptz not null default now(),
  unique (association_id, period)
);
alter table public.association_bulletins enable row level security;
create policy association_bulletins_read on public.association_bulletins for select to authenticated
  using (private.can_read_association(association_id));
revoke insert, update, delete, truncate on public.association_bulletins from anon, authenticated;

create or replace function private.association_bulletin_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Un bulletin financier émis ne peut être ni modifié ni supprimé' using errcode = '42501';
end $$;
create trigger association_bulletins_guard before update on public.association_bulletins
  for each row execute function private.association_bulletin_guard();
create trigger association_bulletins_no_delete before delete on public.association_bulletins
  for each row when (pg_trigger_depth() = 0) execute function private.association_bulletin_guard();

-- Émet les bulletins manquants de toutes les semaines écoulées (depuis la création de l'association).
create or replace function private.association_bulletins_emit(p_assoc uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare a public.associations; v_week timestamptz; v_last timestamptz := private.assoc_week_start(private.assoc_week_start(now()) - interval '4 days');
  v_d jsonb; v_n int := 0;
begin
  select * into a from public.associations where id = p_assoc;
  if a.id is null then return 0; end if;
  v_week := greatest(private.assoc_week_start(a.created_at), private.assoc_week_start(v_last - interval '520 weeks'));
  -- après une dissolution, plus de bulletin au-delà de la semaine de dissolution
  if a.status = 'dissoute' then v_last := least(v_last, private.assoc_week_start(a.updated_at)); end if;
  while v_week <= v_last loop
    if not exists (select 1 from public.association_bulletins where association_id = p_assoc and period_start = v_week) then
      v_d := private.association_week(p_assoc, v_week);
      insert into public.association_bulletins(association_id, ref, period, period_start, period_end,
        solde_debut, entrees, depenses, regularisations, solde_fin, data)
      values (p_assoc, private.new_ref('AB'), v_d->>'period', v_week, private.assoc_next_week(v_week),
        (v_d->>'solde_debut')::bigint, (v_d->>'entrees')::bigint, (v_d->>'depenses')::bigint,
        (v_d->>'regularisations')::bigint, (v_d->>'solde_fin')::bigint,
        v_d - 'period' - 'period_start' - 'period_end' - 'solde_debut' - 'entrees' - 'depenses' - 'regularisations' - 'solde_fin')
      on conflict (association_id, period) do nothing;
      v_n := v_n + 1;
    end if;
    v_week := private.assoc_next_week(v_week);
  end loop;
  return v_n;
end $$;

-- Appelée à l'ouverture des pages : émet ce qui manque pour les associations visibles.
create or replace function public.association_bulletins_sync(p_assoc uuid default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int := 0; r record;
begin
  if p_assoc is not null then
    if not private.can_read_association(p_assoc) then raise exception 'Accès refusé' using errcode = '42501'; end if;
    return private.association_bulletins_emit(p_assoc);
  end if;
  for r in select id from public.associations where private.can_read_association(id) loop
    v_n := v_n + private.association_bulletins_emit(r.id);
  end loop;
  return v_n;
end $$;

-- Semaine en cours (aperçu, non figé).
create or replace function public.association_week_current(p_assoc uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_read_association(p_assoc) then raise exception 'Accès refusé' using errcode = '42501'; end if;
  return private.association_week(p_assoc, private.assoc_week_start(now()));
end $$;

-- Saisie : uniquement dans la semaine en cours.
create or replace function private.association_entry_week_check() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.occurred_at < private.assoc_week_start(now()) then
    raise exception 'Semaine close : une opération se saisit dans la semaine en cours (depuis lundi 00 h). Le bulletin de la semaine précédente est déjà arrêté.'
      using errcode = '22023';
  end if;
  return new;
end $$;
create trigger association_entries_week before insert on public.association_entries
  for each row execute function private.association_entry_week_check();

revoke all on function private.association_week(uuid, timestamptz), private.association_bulletins_emit(uuid) from public, anon, authenticated;
revoke all on function public.association_bulletins_sync(uuid), public.association_week_current(uuid) from public, anon;
grant execute on function public.association_bulletins_sync(uuid), public.association_week_current(uuid) to authenticated;
