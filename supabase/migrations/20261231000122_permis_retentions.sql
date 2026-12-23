-- =============================================================================
-- 0122 — Permis de conduire : rétentions et suspensions.
-- Une rétention est saisie « en attente ». Son traitement la passe « traitée »
-- avec une décision : annulation de la rétention (restitution du permis) ou
-- suspension pour une durée donnée. Motifs obligatoires, tout est tracé.
-- Photo du permis (stockage privé) et nom du casier où il est rangé.
-- =============================================================================

insert into public.permissions(code, category, label, description, sensitive) values
  ('permis.read', 'Permis de conduire', 'Consulter les rétentions et suspensions de permis', 'Liste des rétentions, décisions et suspensions en cours', false),
  ('permis.write', 'Permis de conduire', 'Saisir une rétention de permis', 'Enregistrer une rétention (en attente) et la corriger tant qu''elle n''est pas traitée', false),
  ('permis.decide', 'Permis de conduire', 'Traiter les rétentions de permis', 'Annuler une rétention ou prononcer une suspension avec sa durée et ses motifs ; lever une suspension', true)
on conflict (code) do nothing;
insert into public.user_permissions(user_id, permission_code)
select distinct user_id, c from public.user_permissions, unnest(array['permis.read', 'permis.write', 'permis.decide']) c where permission_code = 'admin.permissions'
on conflict do nothing;

create table public.permis_retentions (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  holder_name text not null check (length(trim(holder_name)) between 2 and 120),
  holder_birth date,
  holder_phone text check (holder_phone is null or length(holder_phone) <= 40),
  permit_number text check (permit_number is null or length(permit_number) <= 40),
  vehicle text check (vehicle is null or length(vehicle) <= 120),
  locker text check (locker is null or length(locker) <= 60),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}\.jpg$'),
  retained_at timestamptz not null default now(),
  place text check (place is null or length(place) <= 200),
  service text check (service is null or length(service) <= 120),
  officer text check (officer is null or length(officer) <= 120),
  infraction text not null check (infraction in ('alcool', 'stupefiants', 'exces_vitesse', 'refus_obtemperer', 'delit_fuite', 'conduite_dangereuse', 'telephone', 'autre')),
  facts text not null check (length(trim(facts)) between 3 and 4000),
  status text not null default 'en_attente' check (status in ('en_attente', 'traitee')),
  decision text check (decision in ('annulee', 'suspension')),
  suspension_amount int check (suspension_amount is null or suspension_amount between 1 and 1000),
  suspension_unit text check (suspension_unit in ('heures', 'jours', 'semaines', 'mois')),
  suspension_start timestamptz,
  suspension_end timestamptz,
  decision_reasons text check (decision_reasons is null or length(decision_reasons) <= 4000),
  decided_at timestamptz,
  decided_by uuid references public.profiles(id),
  decided_by_name text,
  lifted_at timestamptz,
  lifted_by_name text,
  lift_reason text,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id),
  created_by_name text,
  updated_at timestamptz not null default now(),
  check ((status = 'en_attente') = (decision is null)),
  check (decision is distinct from 'suspension' or (suspension_amount is not null and suspension_unit is not null and suspension_start is not null and suspension_end > suspension_start))
);
create index permis_retentions_status_idx on public.permis_retentions(status, retained_at desc);
create index permis_retentions_holder_idx on public.permis_retentions(lower(holder_name));
create trigger permis_retentions_nodelete before delete on public.permis_retentions for each row execute function private.forbid_delete();
alter table public.permis_retentions enable row level security;
create policy permis_retentions_read on public.permis_retentions for select to authenticated
  using (private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide']));

-- Photos des permis : privées, lues par les habilités, déposées par la saisie.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('permis-photos', 'permis-photos', false, 3145728, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 3145728, allowed_mime_types = array['image/jpeg'];
drop policy if exists permis_photos_read on storage.objects;
create policy permis_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'permis-photos' and private.has_any_perm(array['permis.read', 'permis.write', 'permis.decide']));
drop policy if exists permis_photos_insert on storage.objects;
create policy permis_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'permis-photos' and private.has_perm('permis.write') and name ~ '^[0-9a-f-]{36}\.jpg$');

create or replace function private.permis_txt(p text, p_max int) returns text language sql immutable as $$
  select left(nullif(trim(coalesce(p, '')), ''), p_max)
$$;

-- Saisie (p_id null) ou correction tant que la rétention est en attente.
create or replace function public.permis_retention_save(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_id uuid; v_name text; v_facts text; v_inf text; v_at timestamptz; v_birth date; v_photo text;
begin
  perform private.require_perm('permis.write');
  v_name := private.permis_txt(p ->> 'holder_name', 120);
  v_facts := private.permis_txt(p ->> 'facts', 4000);
  v_inf := coalesce(nullif(p ->> 'infraction', ''), 'autre');
  if v_name is null or length(v_name) < 2 then raise exception 'Nom du titulaire obligatoire' using errcode = '22023'; end if;
  if v_facts is null or length(v_facts) < 3 then raise exception 'Décrivez les faits' using errcode = '22023'; end if;
  if v_inf not in ('alcool', 'stupefiants', 'exces_vitesse', 'refus_obtemperer', 'delit_fuite', 'conduite_dangereuse', 'telephone', 'autre') then
    raise exception 'Infraction invalide' using errcode = '22023';
  end if;
  begin
    v_at := coalesce(nullif(p ->> 'retained_at', '')::timestamptz, now());
    v_birth := nullif(p ->> 'holder_birth', '')::date;
  exception when others then raise exception 'Date invalide' using errcode = '22023'; end;
  v_photo := nullif(p ->> 'photo_path', '');
  if v_photo is not null and v_photo !~ '^[0-9a-f-]{36}\.jpg$' then raise exception 'Photo invalide' using errcode = '22023'; end if;
  if v_at > now() + interval '1 hour' then raise exception 'La date de rétention ne peut pas être dans le futur' using errcode = '22023'; end if;

  if p_id is null then
    insert into public.permis_retentions(ref, holder_name, holder_birth, holder_phone, permit_number, vehicle, locker, photo_path, retained_at, place, service, officer,
      infraction, facts, created_by, created_by_name)
    values (private.new_ref('PC'), v_name, v_birth, private.permis_txt(p ->> 'holder_phone', 40), private.permis_txt(p ->> 'permit_number', 40),
      private.permis_txt(p ->> 'vehicle', 120), private.permis_txt(p ->> 'locker', 60), v_photo, v_at, private.permis_txt(p ->> 'place', 200), private.permis_txt(p ->> 'service', 120),
      private.permis_txt(p ->> 'officer', 120), v_inf, v_facts, auth.uid(), private.actor_name())
    returning id into v_id;
    perform private.audit('permis_retention_create', 'permis_retentions', v_id::text, null, jsonb_build_object('titulaire', v_name, 'infraction', v_inf), 'permis');
  else
    select * into r from public.permis_retentions where id = p_id for update;
    if r.id is null then raise exception 'Rétention introuvable' using errcode = 'P0002'; end if;
    if r.status <> 'en_attente' then raise exception 'Une rétention traitée ne peut plus être modifiée' using errcode = '22023'; end if;
    update public.permis_retentions set holder_name = v_name, holder_birth = v_birth, holder_phone = private.permis_txt(p ->> 'holder_phone', 40),
      permit_number = private.permis_txt(p ->> 'permit_number', 40), vehicle = private.permis_txt(p ->> 'vehicle', 120),
      locker = private.permis_txt(p ->> 'locker', 60), photo_path = v_photo, retained_at = v_at,
      place = private.permis_txt(p ->> 'place', 200), service = private.permis_txt(p ->> 'service', 120), officer = private.permis_txt(p ->> 'officer', 120),
      infraction = v_inf, facts = v_facts, updated_at = now()
    where id = p_id;
    v_id := p_id;
    perform private.audit('permis_retention_update', 'permis_retentions', v_id::text, null, jsonb_build_object('titulaire', v_name, 'infraction', v_inf), 'permis');
  end if;
  return v_id;
end $$;

-- Traitement : annulation de la rétention ou suspension avec durée. Motifs obligatoires.
create or replace function public.permis_retention_decide(p_id uuid, p_decision text, p_reasons text,
  p_amount int default null, p_unit text default null, p_start timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_start timestamptz; v_end timestamptz; v_reasons text;
begin
  perform private.require_perm('permis.decide');
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null then raise exception 'Rétention introuvable' using errcode = 'P0002'; end if;
  if r.status <> 'en_attente' then raise exception 'Cette rétention est déjà traitée' using errcode = '22023'; end if;
  if p_decision not in ('annulee', 'suspension') then raise exception 'Décision invalide' using errcode = '22023'; end if;
  v_reasons := private.permis_txt(p_reasons, 4000);
  if v_reasons is null or length(v_reasons) < 3 then raise exception 'Les motifs de la décision sont obligatoires' using errcode = '22023'; end if;
  if p_decision = 'suspension' then
    if p_amount is null or p_amount < 1 or p_amount > 1000 then raise exception 'Durée de suspension invalide' using errcode = '22023'; end if;
    if p_unit not in ('heures', 'jours', 'semaines', 'mois') then raise exception 'Unité de durée invalide' using errcode = '22023'; end if;
    v_start := coalesce(p_start, r.retained_at);
    v_end := v_start + make_interval(hours => case when p_unit = 'heures' then p_amount else 0 end,
      days => case p_unit when 'jours' then p_amount when 'semaines' then p_amount * 7 else 0 end,
      months => case when p_unit = 'mois' then p_amount else 0 end);
  end if;
  update public.permis_retentions set status = 'traitee', decision = p_decision, decision_reasons = v_reasons,
    suspension_amount = case when p_decision = 'suspension' then p_amount end, suspension_unit = case when p_decision = 'suspension' then p_unit end,
    suspension_start = v_start, suspension_end = v_end,
    decided_at = now(), decided_by = auth.uid(), decided_by_name = private.actor_name(), updated_at = now()
  where id = p_id;
  perform private.audit('permis_retention_decide', 'permis_retentions', p_id::text, jsonb_build_object('statut', 'en_attente'),
    jsonb_build_object('decision', p_decision, 'duree', case when p_decision = 'suspension' then p_amount || ' ' || p_unit end, 'fin', v_end), 'permis', v_reasons);
end $$;

-- Levée anticipée d'une suspension en cours (motif obligatoire).
create or replace function public.permis_suspension_lift(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.permis_retentions; v_reason text;
begin
  perform private.require_perm('permis.decide');
  select * into r from public.permis_retentions where id = p_id for update;
  if r.id is null or r.decision is distinct from 'suspension' then raise exception 'Suspension introuvable' using errcode = 'P0002'; end if;
  if r.lifted_at is not null or r.suspension_end <= now() then raise exception 'Cette suspension n''est plus en cours' using errcode = '22023'; end if;
  v_reason := private.permis_txt(p_reason, 2000);
  if v_reason is null then raise exception 'Motif obligatoire' using errcode = '22023'; end if;
  update public.permis_retentions set lifted_at = now(), lifted_by_name = private.actor_name(), lift_reason = v_reason, updated_at = now() where id = p_id;
  perform private.audit('permis_suspension_lift', 'permis_retentions', p_id::text, null, jsonb_build_object('fin_prevue', r.suspension_end), 'permis', v_reason);
end $$;

revoke all on function private.permis_txt(text, int) from public, anon, authenticated;
revoke all on function public.permis_retention_save(uuid, jsonb), public.permis_retention_decide(uuid, text, text, int, text, timestamptz),
  public.permis_suspension_lift(uuid, text) from public, anon;
grant execute on function public.permis_retention_save(uuid, jsonb), public.permis_retention_decide(uuid, text, text, int, text, timestamptz),
  public.permis_suspension_lift(uuid, text) to authenticated;
