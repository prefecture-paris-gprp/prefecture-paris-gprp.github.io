-- =============================================================================
-- 0100 — Annonce Discord automatique des arrêtés publiés et abrogés.
--  Deux événements configurables dans « Notifications Discord » (webhook,
--  message, activation) ; émis par un déclencheur sur citizen_posts dès qu'un
--  arrêté passe à « publié » ou « abrogé ».
-- =============================================================================

insert into public.notification_events(code, category, label, description, variables, default_template, enabled, mention_mode, sort_order) values
 ('arrete_publie', 'Espace citoyen', 'Arrêté publié', 'Annonce de chaque arrêté publié dans l''espace citoyen (salon d''annonces : configurez un webhook).',
  '{numero,objet,date,lien}', '📜 **Arrêté n°{numero}** publié — {objet}\nFait à Paris, le {date}.\n{lien}', true, 'aucune', 130),
 ('arrete_abroge', 'Espace citoyen', 'Arrêté abrogé', 'Annonce de l''abrogation d''un arrêté.',
  '{numero,objet,date,motif,lien}', '🚫 **Arrêté n°{numero}** abrogé le {date} — {objet}\nMotif : {motif}\n{lien}', true, 'aucune', 131)
on conflict (code) do nothing;

create or replace function private.citizen_arrete_discord_trg()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_date text;
begin
  if new.kind <> 'arrete' or (tg_op = 'UPDATE' and new.status is not distinct from old.status) then return new; end if;
  if new.status = 'publie' then
    v_date := to_char(coalesce((new.model ->> 'faitLe')::date, (coalesce(new.published_at, now()) at time zone 'Europe/Paris')::date), 'DD/MM/YYYY');
    perform private.emit_event('arrete_publie', 'arrete-pub-' || new.id, jsonb_build_object('numero', coalesce(new.ref, '—'), 'objet', new.title,
      'date', v_date, 'message', 'Arrêté n°' || coalesce(new.ref, '—') || ' publié : ' || new.title), null, null, '/citoyens/arretes/' || new.id);
  elsif new.status = 'abroge' then
    v_date := to_char((coalesce(new.ended_at, now()) at time zone 'Europe/Paris')::date, 'DD/MM/YYYY');
    perform private.emit_event('arrete_abroge', 'arrete-abr-' || new.id, jsonb_build_object('numero', coalesce(new.ref, '—'), 'objet', new.title,
      'date', v_date, 'motif', coalesce(nullif(trim(new.end_reason), ''), '—'), 'message', 'Arrêté n°' || coalesce(new.ref, '—') || ' abrogé : ' || new.title),
      null, null, '/citoyens/arretes/' || new.id);
  end if;
  return new;
end $$;

drop trigger if exists citizen_arrete_discord on public.citizen_posts;
create trigger citizen_arrete_discord after update of status on public.citizen_posts
  for each row execute function private.citizen_arrete_discord_trg();
drop trigger if exists citizen_arrete_discord_ins on public.citizen_posts;
create trigger citizen_arrete_discord_ins after insert on public.citizen_posts
  for each row when (new.kind = 'arrete' and new.status = 'publie') execute function private.citizen_arrete_discord_trg();
