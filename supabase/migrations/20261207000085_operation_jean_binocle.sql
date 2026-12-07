-- =============================================================================
-- 0085 — Easter egg « OPÉRATION JEAN BINOCLE – DOSSIER CLASSIFIÉ ».
-- Jeu fictif et totalement isolé : tables dédiées (jb_*), aucune donnée métier
-- lue ni modifiée, aucun droit accordé dans l'intranet.
--   * public.jb_progress : progression par personne (lecture de SA ligne
--     uniquement ; aucune écriture directe : tout passe par les fonctions jb_*).
--   * public.jb_attempts : essais récents (limitation anti-force brute).
--   * private.jb_nodes   : scénario (indices, objets, documents, énigmes).
--     Les réponses n'y figurent qu'en empreintes sha256 (clé:réponse
--     normalisée) et ne sont jamais renvoyées au navigateur.
-- Le navigateur ne reçoit que les éléments déjà débloqués : un contenu verrouillé
-- n'existe pas côté client et aucune page secrète n'a d'adresse propre.
-- Réservé au personnel de la Préfecture (private.is_prefecture_staff).
-- =============================================================================

create table public.jb_progress (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  status text not null default 'en_cours' check (status in ('en_cours', 'termine')),
  chapter int not null default 1,
  chapters_done int[] not null default '{}',
  found text[] not null default '{}',     -- indices découverts dans le site
  items text[] not null default '{}',     -- objets récupérés
  codes text[] not null default '{}',     -- codes et mots clés validés
  solved text[] not null default '{}',    -- énigmes résolues
  viewed text[] not null default '{}',    -- documents consultés
  hints jsonb not null default '{}',      -- nombre d'aides révélées par élément
  wrong int not null default 0,
  false_leads int not null default 0,
  log jsonb not null default '[]',
  badge text check (badge in ('or', 'argent', 'bronze')),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table public.jb_progress enable row level security;
create policy jb_progress_own on public.jb_progress for select to authenticated using (user_id = auth.uid());
revoke all on public.jb_progress from public, anon, authenticated;
grant select on public.jb_progress to authenticated;

create table public.jb_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  key text not null,
  at timestamptz not null default now()
);
create index jb_attempts_user on public.jb_attempts(user_id, key, at);
alter table public.jb_attempts enable row level security;
revoke all on public.jb_attempts from public, anon, authenticated;

create table private.jb_nodes (
  key text primary key,
  kind text not null check (kind in ('cle', 'chapitre', 'trace', 'objet', 'document', 'puzzle', 'lieu')),
  chapter int not null,
  sort int not null default 0,
  title text not null,
  route text,
  requires text[] not null default '{}',
  content jsonb not null default '{}',
  answers text[] not null default '{}',
  feedback jsonb not null default '{}',
  hints text[] not null default '{}',
  solve_text text
);
revoke all on private.jb_nodes from public, anon, authenticated;

-- Normalisation des réponses : majuscules, sans accents, lettres et chiffres seulement.
create or replace function private.jb_norm(p text) returns text language sql immutable set search_path = '' as $$
  select regexp_replace(upper(translate(coalesce(p, ''),
    'àâäáãåéèêëíìîïóòôöõúùûüçñÿÀÂÄÁÃÅÉÈÊËÍÌÎÏÓÒÔÖÕÚÙÛÜÇÑŸ', 'aaaaaaeeeeiiiiooooouuuucnyAAAAAAEEEEIIIIOOOOOUUUUCNY')), '[^A-Z0-9]', '', 'g')
$$;
create or replace function private.jb_hash(p_key text, p_answer text) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_key || ':' || private.jb_norm(p_answer), 'UTF8')), 'hex')
$$;

-- Limite : 12 essais par élément et par tranche de 5 minutes.
create or replace function private.jb_throttle(p_key text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.jb_attempts where user_id = auth.uid() and at < now() - interval '1 hour';
  if (select count(*) from public.jb_attempts where user_id = auth.uid() and key = p_key and at > now() - interval '5 minutes') >= 12 then
    raise exception 'Trop d''essais. Jean vous conseille une pause café : réessayez dans quelques minutes.' using errcode = '54000';
  end if;
  insert into public.jb_attempts(user_id, key) values (auth.uid(), p_key);
end $$;

create or replace function private.jb_log(p_user uuid, p_text text) returns void language sql security definer set search_path = '' as $$
  update public.jb_progress set log = (select coalesce(jsonb_agg(e order by o), '[]'::jsonb) from (
      select e, o from jsonb_array_elements(log || jsonb_build_array(jsonb_build_object('at', now(), 'x', p_text))) with ordinality t(e, o)
      order by o desc limit 150) z)
  where user_id = p_user
$$;

-- Recalcule chapitre, chapitres terminés, objets et codes à partir des étapes franchies.
create or replace function private.jb_refresh(p_user uuid) returns void language sql security definer set search_path = '' as $$
  update public.jb_progress p set
    items = coalesce((select array_agg(n.key order by n.chapter, n.sort) from private.jb_nodes n
                      where n.kind = 'objet' and n.requires <@ (p.found || p.solved || p.viewed)), '{}'),
    chapter = coalesce((select max(n.chapter) from private.jb_nodes n
                        where n.kind = 'chapitre' and n.requires <@ (p.found || p.solved || p.viewed)), 1),
    chapters_done = coalesce((select array_agg(n.chapter order by n.chapter) from private.jb_nodes n
                              where n.kind = 'chapitre' and jsonb_array_length(n.content -> 'gate') > 0
                                and array(select jsonb_array_elements_text(n.content -> 'gate')) <@ p.solved), '{}'),
    codes = coalesce((select array_agg(n.key order by n.chapter, n.sort) from private.jb_nodes n
                      where n.kind = 'puzzle' and n.key = any(p.solved) and n.content ->> 'input' in ('code', 'text')), '{}'),
    updated_at = now()
  where p.user_id = p_user
$$;

create or replace function private.jb_require() returns public.jb_progress language plpgsql stable security definer set search_path = '' as $$
declare p public.jb_progress;
begin
  if auth.uid() is null or not private.is_prefecture_staff(auth.uid()) then
    raise exception 'Signal brouillé.' using errcode = '42501';
  end if;
  select * into p from public.jb_progress where user_id = auth.uid();
  if not found then raise exception 'Opération inactive.' using errcode = '42501'; end if;
  return p;
end $$;

-- État visible du jeu : uniquement les éléments débloqués (sans réponses).
create or replace function public.jb_state() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare p public.jb_progress; d text[];
begin
  if auth.uid() is null or not private.is_prefecture_staff(auth.uid()) then return jsonb_build_object('active', false, 'eligible', false); end if;
  select * into p from public.jb_progress where user_id = auth.uid();
  if not found then return jsonb_build_object('active', false, 'eligible', true); end if;
  d := p.found || p.solved || p.viewed;
  return jsonb_build_object('active', true, 'eligible', true,
    'progress', jsonb_build_object('status', p.status, 'chapter', p.chapter, 'chapters_done', to_jsonb(p.chapters_done),
      'found', to_jsonb(p.found), 'items', to_jsonb(p.items), 'codes', to_jsonb(p.codes), 'solved', to_jsonb(p.solved), 'viewed', to_jsonb(p.viewed),
      'hints_used', (select coalesce(sum(value::int), 0) from jsonb_each_text(p.hints)), 'wrong', p.wrong, 'false_leads', p.false_leads,
      'badge', p.badge, 'started_at', p.started_at, 'updated_at', p.updated_at, 'finished_at', p.finished_at, 'log', p.log,
      'total_traces', (select count(*) from private.jb_nodes where kind = 'trace'),
      'total_documents', (select count(*) from private.jb_nodes where kind = 'document')),
    'nodes', coalesce((select jsonb_agg(x order by o1, o2) from (
      select n.chapter as o1, n.sort as o2, case
        when n.requires <@ d then jsonb_build_object('key', n.key, 'kind', n.kind, 'chapter', n.chapter, 'title', n.title, 'route', n.route,
          'open', true, 'done', n.key = any(d),
          'content', case when n.kind = 'trace' and not n.key = any(d) then n.content - 'doc' else n.content end,
          'hints', to_jsonb(n.hints[1:coalesce((p.hints ->> n.key)::int, 0)]), 'hints_total', coalesce(array_length(n.hints, 1), 0),
          'solve_text', case when n.key = any(d) then n.solve_text end)
        when n.kind = 'document' then jsonb_build_object('key', n.key, 'kind', n.kind, 'chapter', n.chapter, 'title', n.title, 'open', false,
          'content', jsonb_build_object('parent', n.content -> 'parent', 'file', n.content -> 'file', 'style', n.content -> 'style'))
        when n.kind = 'chapitre' then jsonb_build_object('key', n.key, 'kind', n.kind, 'chapter', n.chapter, 'title', n.title, 'open', false, 'content', '{}'::jsonb)
      end as x
      from private.jb_nodes n where n.kind <> 'cle') z where x is not null), '[]'::jsonb));
end $$;

-- Activation : identifiant de l'agent disparu, vérifié côté serveur.
create or replace function public.jb_activate(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.is_prefecture_staff(auth.uid()) then
    raise exception 'Signal brouillé.' using errcode = '42501';
  end if;
  perform private.jb_throttle('activation');
  if length(coalesce(p_code, '')) > 100 or not exists (
      select 1 from private.jb_nodes where key = 'activation' and private.jb_hash('activation', p_code) = any(answers)) then
    return jsonb_build_object('ok', false, 'message', 'IDENTIFIANT INCONNU. LE SIGNAL SE PERD…');
  end if;
  if not exists (select 1 from public.jb_progress where user_id = auth.uid()) then
    insert into public.jb_progress(user_id) values (auth.uid());
    perform private.jb_log(auth.uid(), 'Signal de détresse de Jean Binocle intercepté.');
    perform private.jb_refresh(auth.uid());
  end if;
  return jsonb_build_object('ok', true, 'state', public.jb_state());
end $$;

create or replace function public.jb_discover(p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.jb_progress := private.jb_require(); n private.jb_nodes;
begin
  select * into n from private.jb_nodes where key = p_key and kind = 'trace';
  if not found or not n.requires <@ (p.found || p.solved || p.viewed) then raise exception 'Rien à trouver ici.' using errcode = '22023'; end if;
  if not p_key = any(p.found) then
    update public.jb_progress set found = jb_progress.found || p_key where user_id = auth.uid();
    perform private.jb_log(auth.uid(), 'Indice découvert : ' || n.title);
    perform private.jb_refresh(auth.uid());
  end if;
  return public.jb_state();
end $$;

create or replace function public.jb_view(p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.jb_progress := private.jb_require(); n private.jb_nodes;
begin
  select * into n from private.jb_nodes where key = p_key and kind = 'document';
  if not found or not n.requires <@ (p.found || p.solved || p.viewed) then raise exception 'Document verrouillé.' using errcode = '22023'; end if;
  if not p_key = any(p.viewed) then
    update public.jb_progress set viewed = jb_progress.viewed || p_key where user_id = auth.uid();
    perform private.jb_log(auth.uid(), 'Document consulté : ' || n.title);
    perform private.jb_refresh(auth.uid());
  end if;
  return public.jb_state();
end $$;

-- Validation d'une énigme ou d'un code (contrôle serveur, essais limités).
create or replace function public.jb_solve(p_key text, p_answer text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.jb_progress := private.jb_require(); n private.jb_nodes; v_hash text; v_fb text; v_hints int;
begin
  select * into n from private.jb_nodes where key = p_key and kind = 'puzzle';
  if not found or not n.requires <@ (p.found || p.solved || p.viewed) then raise exception 'Énigme indisponible.' using errcode = '22023'; end if;
  if p_key = any(p.solved) then return jsonb_build_object('ok', true, 'message', n.solve_text, 'state', public.jb_state()); end if;
  if length(coalesce(p_answer, '')) > 200 then raise exception 'Réponse trop longue.' using errcode = '22023'; end if;
  perform private.jb_throttle(p_key);
  v_hash := private.jb_hash(p_key, p_answer);
  if not v_hash = any(n.answers) then
    v_fb := n.feedback ->> v_hash;
    update public.jb_progress set wrong = jb_progress.wrong + 1, false_leads = jb_progress.false_leads + (v_fb is not null)::int, updated_at = now() where user_id = auth.uid();
    if v_fb is not null then perform private.jb_log(auth.uid(), 'Fausse piste : ' || n.title); end if;
    return jsonb_build_object('ok', false, 'message', coalesce(v_fb, n.content ->> 'wrong', 'Ce n''est pas ça.'), 'false_lead', v_fb is not null);
  end if;
  update public.jb_progress set solved = jb_progress.solved || p_key where user_id = auth.uid();
  perform private.jb_log(auth.uid(), 'Résolu : ' || n.title);
  if p_key = 'p_appel' then
    select coalesce(sum(value::int), 0) into v_hints from public.jb_progress, jsonb_each_text(hints) where user_id = auth.uid();
    update public.jb_progress set status = 'termine', finished_at = coalesce(finished_at, now()),
      badge = case when v_hints <= 3 then 'or' when v_hints <= 10 then 'argent' else 'bronze' end
    where user_id = auth.uid();
    perform private.jb_log(auth.uid(), 'Opération terminée : Jean Binocle est libre.');
  end if;
  perform private.jb_refresh(auth.uid());
  return jsonb_build_object('ok', true, 'message', n.solve_text, 'state', public.jb_state());
end $$;

-- Aide progressive (énigme ou chapitre en cours).
create or replace function public.jb_hint(p_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.jb_progress := private.jb_require(); n private.jb_nodes; v_n int;
begin
  select * into n from private.jb_nodes where key = p_key and kind in ('puzzle', 'chapitre');
  if not found or not n.requires <@ (p.found || p.solved || p.viewed) then raise exception 'Aucune aide disponible.' using errcode = '22023'; end if;
  v_n := coalesce((p.hints ->> p_key)::int, 0);
  if v_n < coalesce(array_length(n.hints, 1), 0) then
    update public.jb_progress set hints = jb_progress.hints || jsonb_build_object(p_key, v_n + 1), updated_at = now() where user_id = auth.uid();
    perform private.jb_log(auth.uid(), 'Aide demandée : ' || n.title);
  end if;
  return public.jb_state();
end $$;

-- Recommencer depuis le début (confirmation demandée côté site).
create or replace function public.jb_reset() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform private.jb_require();
  delete from public.jb_progress where user_id = auth.uid();
  delete from public.jb_attempts where user_id = auth.uid();
  insert into public.jb_progress(user_id) values (auth.uid());
  perform private.jb_log(auth.uid(), 'Opération relancée depuis le début.');
  perform private.jb_refresh(auth.uid());
  return public.jb_state();
end $$;

-- Badge cosmétique affiché sur « Mon espace » (sa propre ligne uniquement).
create or replace function public.jb_badge() returns jsonb language sql stable security definer set search_path = '' as $$
  select case when p.status = 'termine' then jsonb_build_object('badge', p.badge, 'finished_at', p.finished_at,
    'seconds', extract(epoch from p.finished_at - p.started_at)::bigint) end
  from public.jb_progress p where p.user_id = auth.uid()
$$;

revoke all on function public.jb_state(), public.jb_activate(text), public.jb_discover(text), public.jb_view(text), public.jb_solve(text, text),
  public.jb_hint(text), public.jb_reset(), public.jb_badge() from public, anon;
grant execute on function public.jb_state(), public.jb_activate(text), public.jb_discover(text), public.jb_view(text), public.jb_solve(text, text),
  public.jb_hint(text), public.jb_reset(), public.jb_badge() to authenticated;
revoke all on function private.jb_throttle(text), private.jb_log(uuid, text), private.jb_refresh(uuid), private.jb_require() from public, anon, authenticated;

-- Scénario (généré ; réponses hachées).
insert into private.jb_nodes(key, kind, chapter, sort, title, route, requires, content, answers, feedback, hints, solve_text) values
($jb$activation$jb$, $jb$cle$jb$, 0, 0, $jb$Activation$jb$, null, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$807ddf69a5b698371abc9d6d32eb234d058e72eec1c2f3069034850d35686abe$jb$,$jb$7623d8d0b5d0b4cf1c08a628fe86aadefc5bef73d0d20a666fabb89cb099cf63$jb$,$jb$807ddf69a5b698371abc9d6d32eb234d058e72eec1c2f3069034850d35686abe$jb$]::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$c1$jb$, $jb$chapitre$jb$, 1, 0, $jb$Le signal de détresse$jb$, null, '{}'::text[], $jb${"num": 1, "gate": ["p_porte"], "goal": "Retrouver le bureau de Jean et son dernier emplacement connu.", "intro": "Si vous lisez ceci, c'est que vous avez tapoté sur un logo avec une insistance très suspecte. Parfait.\n\nJe m'appelle Jean Binocle, stagiaire aux Finances publiques. J'ai trouvé une anomalie dans une déclaration. Une grosse. Depuis, on me suit dans les couloirs (et pas seulement Odile pour ses croissants).\n\nS'il m'arrive quelque chose, j'ai semé des indices un peu partout dans l'intranet. Commencez par les informations officielles : je cache toujours mes affaires là où personne ne lit jamais rien.\n\n— J."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Jean parle des « informations officielles » : ouvrez la page Informations.$jb$,$jb$Sur la page Informations, un petit post-it dépasse en bas de l'écran. Touchez-le.$jb$,$jb$Les lettres surlignées de la note de service forment le nom d'une page du site : allez-y, puis ouvrez l'agenda de Jean.$jb$]::text[], null),
($jb$c2$jb$, $jb$chapitre$jb$, 2, 0, $jb$Les archives interdites$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"num": 2, "gate": ["p_complice"], "goal": "Fouiller les archives et le poste de Jean pour identifier qui, au service, couvre la fraude.", "intro": "La porte S-2 s'ouvre dans un grincement très administratif. Odeur de papier, de poussière et de café froid.\n\nLe poste de Jean a été descendu ici « temporairement » il y a trois ans. Sa session est encore ouverte. Évidemment."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Ouvrez les Archives S-2 depuis votre inventaire (barre en bas) et lisez chaque document.$jb$,$jb$Le poste de Jean est aussi dans l'inventaire : sa messagerie est très bavarde.$jb$,$jb$Les tampons « B.L. » et le courriel envoyé « à tout le service » désignent la même personne. Signalez-la depuis le poste de Jean.$jb$]::text[], null),
($jb$c3$jb$, $jb$chapitre$jb$, 3, 0, $jb$Le téléphone de Jean$jb$, null, array[$jb$p_complice$jb$]::text[], $jb${"num": 3, "gate": ["p_plaque"], "goal": "Retrouver le téléphone de Jean, le déverrouiller et identifier le véhicule des ravisseurs.", "intro": "Au moment où vous signez le signalement, une vibration. Quelque part dans l'intranet, un téléphone sonne dans le vide.\n\nJean l'a caché derrière un texte que personne ne lit jamais jusqu'au bout."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Un texte que personne ne lit jusqu'au bout… le règlement intérieur.$jb$,$jb$Le code du téléphone est expliqué dans la marge du rapport d'inspection (Archives S-2).$jb$,$jb$Dans le téléphone, la galerie et la messagerie vocale permettent de compléter la plaque du fourgon.$jb$]::text[], null),
($jb$c4$jb$, $jb$chapitre$jb$, 4, 0, $jb$Le carnet personnel$jb$, null, array[$jb$p_plaque$jb$]::text[], $jb${"num": 4, "gate": ["p_cesar", "p_preuves"], "goal": "Retrouver le carnet de Jean, percer ses codes et ouvrir son dossier PREUVES.", "intro": "Un fourgon, un cercle, des millions arrondis… Jean notait tout dans un carnet.\n\nLui qui n'était jamais libre pour les réunions passait pourtant son temps sur un certain planning…"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Jean était toujours « disponible » sur le papier : allez voir la page Mes disponibilités.$jb$,$jb$Dans le carnet : tenez le texte à l'envers devant un miroir, puis déchiffrez le code de César.$jb$,$jb$Une ligne au crayon du carnet donne le mot clé du dossier PREUVES, sur le poste de Jean.$jb$]::text[], null),
($jb$c5$jb$, $jb$chapitre$jb$, 5, 0, $jb$La localisation$jb$, null, array[$jb$p_cesar$jb$,$jb$p_preuves$jb$]::text[], $jb${"num": 5, "gate": ["p_lieu"], "goal": "Croiser les indices sur la carte pour localiser Jean.", "intro": "Sur l'eau. Un jeudi. Un nom d'impôt. Un secteur.\n\nJean avait glissé une carte de Paris dans le rabat de son carnet. Il ne manque plus que la liste des bateaux…"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$La page arrachée du carnet dit où Jean a caché le registre du port.$jb$,$jb$Ouvrez la carte depuis l'inventaire et observez le secteur indiqué par les symboles du carnet.$jb$,$jb$Croisez le registre du port avec les indices du carnet : sur l'eau, le jeudi, un nom d'impôt, le bon secteur.$jb$]::text[], null),
($jb$c6$jb$, $jb$chapitre$jb$, 6, 0, $jb$Le dernier message$jb$, null, array[$jb$p_lieu$jb$]::text[], $jb${"num": 6, "gate": ["p_suspects"], "goal": "Comprendre toute l'affaire et constituer le dossier d'intervention.", "intro": "Péniche localisée. Au même instant, le téléphone de Jean vibre une dernière fois : un message programmé."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Le dossier d'intervention est dans votre inventaire : lisez d'abord le dernier message de Jean.$jb$,$jb$Ne citez que les personnes réellement impliquées dans la fraude.$jb$,$jb$Le gérant de la société écran (dossier PREUVES) et l'inspecteur aux tampons B.L.$jb$]::text[], null),
($jb$c7$jb$, $jb$chapitre$jb$, 7, 0, $jb$Appeler les forces de l'ordre$jb$, null, array[$jb$p_suspects$jb$]::text[], $jb${"num": 7, "gate": ["p_appel"], "goal": "Transmettre le dossier aux forces de l'ordre (simulation).", "intro": "Le dossier est prêt. Il est temps d'appeler.\n\n(Rassurez-vous : tout est fictif. Aucun appel réel n'est passé, aucun message ne sort de l'intranet.)"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, array[$jb$Ouvrez la ligne d'urgence (simulation) depuis l'inventaire.$jb$,$jb$Reprenez le dossier d'intervention : la victime, le lieu et le véhicule y figurent.$jb$,$jb$Jean Binocle, la péniche du quai de la Rapée, le fourgon GS-737-RD.$jb$]::text[], null),
($jb$c8$jb$, $jb$chapitre$jb$, 8, 0, $jb$Épilogue$jb$, null, array[$jb$p_appel$jb$]::text[], $jb${"num": 8, "gate": [], "goal": "Opération terminée.", "intro": "", "steps": ["UNITÉ D'INTERVENTION DÉPLOYÉE", "23 h 12 — Trois véhicules (fictifs) quittent la Préfecture, gyrophares allumés et thermos de café plein.", "23 h 19 — La péniche « La Retenue à la Source » est encerclée par une vedette et deux canards très motivés.", "23 h 21 — Gaston Ravel tente de fuir à la nage. Il est rattrapé par un pédalo de location.", "23 h 24 — Bertrand Lissage est interpellé alors qu'il essayait d'arrondir ses explications.", "23 h 26 — Jean Binocle est retrouvé sain et sauf, en train de refaire la comptabilité de la péniche."], "final": "Je savais que quelqu'un finirait par trouver mes indices. Merci.\n\nJe crois que je vais changer de service… Les impôts, c'est terminé pour moi.\n\n— Jean Binocle"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_note$jb$, $jb$trace$jb$, 1, 1, $jb$Note de service n° 404$jb$, $jb$/informations$jb$, '{}'::text[], $jb${"art": "postit", "doc": {"style": "officiel", "ref": "DFP / BUREAU 404 / NS-404", "title": "NOTE DE SERVICE N° 404", "blocks": [{"t": "kv", "rows": [["Émetteur", "Direction des Finances publiques — Bureau 404"], ["Objet", "Rappel des règles de bonne conduite"], ["Diffusion", "Bureau 404 uniquement (soit Jean)"]]}, {"t": "p", "x": "1. La ma[[c]]hine à café du couloir n'est pas un outil de travail, même le lundi."}, {"t": "p", "x": "2. Les croiss[[a]]nts déposés en salle de pause appartiennent à tout le monde, sauf à Odile."}, {"t": "p", "x": "3. Le stagiaire est prié de cesser de s'intéresser aux dossiers c[[l]]assés."}, {"t": "p", "x": "4. Toute anomalie fiscal[[e]] doit être signalée à sa hiérarchie… puis oubliée."}, {"t": "p", "x": "5. Les clés du bureau 404 so[[n]]t sous le pot de fleurs. Ne le dites à personne."}, {"t": "p", "x": "6. Le bureau [[d]]u stagiaire n'est pas un débarras (sauf décision contraire)."}, {"t": "p", "x": "7. Les réunions du jeudi soi[[r]] sont annulées. Sans raison. Ne posez pas de questions."}, {"t": "p", "x": "8. Les [[i]]mpôts n'attendent pas. Le café non plus."}, {"t": "p", "x": "9. Tout manquement sera sanctionné s[[e]]lon le barème en vigueur (non communiqué)."}, {"t": "p", "x": "10. Me[[r]]ci de votre compréhension."}, {"t": "stamp", "x": "DIFFUSION RESTREINTE", "tone": "red"}, {"t": "margin", "x": "Les lettres surlignées, c'est pour vous. — J."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_agenda$jb$, $jb$trace$jb$, 1, 2, $jb$Agenda de Jean$jb$, $jb$/calendrier$jb$, array[$jb$t_note$jb$]::text[], $jb${"art": "agenda", "doc": {"style": "manuscrit", "title": "Agenda de Jean — semaine 44", "blocks": [{"t": "hand", "x": "Lundi — Réunion avec Odile Tampon (compta). Elle met autant de sucres dans son café qu'un chat a de pattes. Écœurant."}, {"t": "hand", "x": "Mardi — Dossier LAVOIR DORÉ SARL. Une déclaration beaucoup trop propre pour une laverie."}, {"t": "hand", "x": "Mercredi — Demander à M. Lissage pourquoi il a classé le dossier sans l'ouvrir."}, {"t": "hand", "x": "Jeudi, 23 h 47 — Descendre aux archives, porte S-2. Code : les sucres d'Odile, puis le numéro de mon bureau."}, {"t": "hand", "x": "Vendredi — (rien. Si je suis encore là.)"}, {"t": "margin", "x": "Si je ne suis pas revenu vendredi, ce n'est pas un pont."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_cafe$jb$, $jb$trace$jb$, 1, 3, $jb$Tasse d'Odile$jb$, $jb$/$jb$, array[$jb$t_note$jb$]::text[], $jb${"art": "mug", "bonus": true, "doc": {"style": "postit", "title": "Tasse oubliée", "blocks": [{"t": "hand", "x": "TASSE D'ODILE — NE PAS LAVER."}, {"t": "hand", "x": "4 sucres. Toujours 4. Comme les pattes de Moustache, le chat de la compta."}, {"t": "margin", "x": "Indice bonus : vous savez compter les pattes d'un chat. Bravo."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_porte$jb$, $jb$puzzle$jb$, 1, 4, $jb$Porte S-2 — Archives$jb$, null, array[$jb$t_agenda$jb$]::text[], $jb${"parent": "t_agenda", "input": "code", "length": 4, "prompt": "Digicode de la porte S-2. Quatre chiffres.", "wrong": "BIP. La porte reste fermée. Quelque part, un chat compte ses pattes."}$jb$::jsonb, array[$jb$037327e457b59bd7c38d50d6d31e158e4b42a23a55c4e4b4bf9f4a587ca4c6aa$jb$]::text[], $jb${}$jb$::jsonb, array[$jb$Le numéro du bureau de Jean figure sur la note de service.$jb$,$jb$Combien de pattes a un chat ? C'est le nombre de sucres d'Odile.$jb$,$jb$Les sucres d'abord (4), puis le bureau (404).$jb$]::text[], $jb$Clac. La porte S-2 s'ouvre. Les Archives S-2 et le poste de Jean rejoignent votre inventaire.$jb$),
($jb$o_archives$jb$, $jb$objet$jb$, 2, 1, $jb$Archives S-2$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"icon": "archive", "desc": "Cartons, classeurs et secrets mal rangés."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$o_ordinateur$jb$, $jb$objet$jb$, 2, 2, $jb$Poste de Jean$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"icon": "monitor", "desc": "Session ouverte. Fond d'écran : un chat avec des lunettes."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_declaration$jb$, $jb$document$jb$, 2, 1, $jb$Déclaration — LAVOIR DORÉ SARL$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_archives", "file": "pdf", "style": "officiel", "ref": "Formulaire DCA-3 · Semaine 2026-S44", "title": "DÉCLARATION DE CHIFFRE D'AFFAIRES", "blocks": [{"t": "kv", "rows": [["Raison sociale", "LAVOIR DORÉ SARL"], ["Activité", "Laverie automatique"], ["Gérant", "G. R. (signature illisible)"], ["Semaine", "2026-S44"], ["Machines à laver", "3"], ["Salariés", "1"], ["Chiffre d'affaires", "2 400 000 €"], ["Charges", "2 399 999 €"], ["Bénéfice", "1 €"], ["Impôt dû", "0,20 €"]]}, {"t": "margin", "x": "3 machines. 2,4 millions. 800 000 € par machine. Elles lavent quoi, de l'or ?"}, {"t": "stamp", "x": "CLASSÉ SANS SUITE — B.L.", "tone": "red"}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_facture$jb$, $jb$document$jb$, 2, 2, $jb$Facture FA-7741$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_archives", "file": "pdf", "style": "facture", "ref": "CERCLE ARRONDI CONSULTING · 12, quai Imaginaire, Paris", "title": "FACTURE N° FA-7741", "blocks": [{"t": "kv", "rows": [["Client", "LAVOIR DORÉ SARL"], ["Date", "Semaine 2026-S44"], ["Conditions", "Paiement comptant, sans questions"]]}, {"t": "table", "head": ["Désignation", "Qté", "Montant"], "rows": [["Conseil en arrondi stratégique", "1", "1 199 999 €"], ["Optimisation de la virgule", "1", "1 199 999 €"], ["Café", "1", "1 €"], ["TOTAL", "", "2 399 999 €"]]}, {"t": "p", "x": "Arrondi au million supérieur offert pour toute commande avant jeudi."}, {"t": "margin", "x": "Toutes les « charges » de la laverie passent par ce Cercle. Retenir ce numéro de facture : il me servira."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_rapport$jb$, $jb$document$jb$, 2, 3, $jb$Rapport d'inspection (incomplet)$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_archives", "file": "pdf", "style": "officiel", "ref": "Inspecteur : J. Binocle (stagiaire) · Visa : B. Lissage", "title": "RAPPORT D'INSPECTION — LAVOIR DORÉ SARL", "blocks": [{"t": "p", "x": "Constatations : la laverie compte effectivement 3 machines, dont une en panne depuis 2019. Le salarié unique (1) déclare « n'avoir jamais vu de client »."}, {"t": "p", "x": "Les fonds encaissés sont intégralement reversés à un prestataire de « conseil », puis…"}, {"t": "redact", "x": "Paragraphe caviardé au feutre noir."}, {"t": "redact", "x": "Paragraphe caviardé au feutre noir."}, {"t": "p", "x": "Conclusion : [PAGE MANQUANTE]"}, {"t": "stamp", "x": "NE PAS TRANSMETTRE — B.L.", "tone": "red"}, {"t": "margin", "x": "Code de mon téléphone = les machines, puis les salariés, puis les deux derniers chiffres de la semaine de la déclaration. Personne ne lira ce rapport de toute façon."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_fiche_jean$jb$, $jb$document$jb$, 2, 4, $jb$Dossier confidentiel — BINOCLE Jean$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_archives", "file": "folder", "style": "fiche", "ref": "Ressources humaines (fictives)", "title": "BINOCLE Jean", "blocks": [{"t": "kv", "rows": [["Statut", "Stagiaire (6e année consécutive)"], ["Service", "Finances publiques — Bureau 404"], ["Signes particuliers", "Lunettes très épaisses. Curiosité excessive."], ["Évaluation", "« Pose trop de questions. » — B. Lissage"], ["Recommandation", "« Le muter aux archives. Ou plus loin. »"], ["Dernière position connue", "Archives S-2, jeudi, 23 h 47"]]}, {"t": "stamp", "x": "CONFIDENTIEL", "tone": "red"}, {"t": "margin", "x": "Charmant."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_courriels$jb$, $jb$document$jb$, 2, 5, $jb$Messagerie$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_ordinateur", "file": "mail", "style": "mails", "title": "Messagerie — Jean Binocle", "blocks": [{"t": "mail", "from": "Bertrand Lissage", "to": "Tout le service (envoyé par erreur)", "date": "jeu. 23:12", "subject": "TR: Le stagiaire", "x": "Il a ouvert le dossier Lavoir Doré. Je l'ai classé, mais il insiste. Occupez-vous de lui jeudi soir. Ma commission, comme d'habitude, arrondie au million supérieur. — B.\n\n(Ce message était destiné à : contact@cercle-arrondi.example)"}, {"t": "mail", "from": "Bertrand Lissage", "to": "Tout le service", "date": "jeu. 23:13", "subject": "Rappel de message : TR: Le stagiaire", "x": "Bertrand Lissage souhaite rappeler le message « TR: Le stagiaire »."}, {"t": "mail", "from": "Odile Tampon", "to": "Jean Binocle", "date": "mer. 09:02", "subject": "QUI A MANGÉ MES CROISSANTS", "x": "Je sais que c'est toi, Jean. Je te surveille. Je surveille tout le monde. Rends-les."}, {"t": "mail", "from": "Jean Binocle", "to": "Jean Binocle", "date": "mer. 22:40", "subject": "Note pour moi", "x": "Odile est dangereuse, mais uniquement pour les viennoiseries. Le vrai problème, c'est B.L. Et ce « Cercle »."}, {"t": "mail", "from": "Service informatique", "to": "Jean Binocle", "date": "lun. 08:00", "subject": "Votre boîte est pleine à 404 %", "x": "Merci de supprimer vos 3 812 photos de chat."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_historique$jb$, $jb$document$jb$, 2, 6, $jb$Historique du navigateur$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_ordinateur", "file": "web", "style": "navigateur", "title": "Historique — jeudi", "blocks": [{"t": "table", "head": ["Heure", "Recherche"], "rows": [["22:58", "comment arrondir 2 399 999 sans que ça se voie"], ["23:01", "péniche avec un nom rigolo d'impôt"], ["23:05", "les chats comptent-ils comme salariés"], ["23:20", "Bertrand Lissage inspecteur principal patrimoine bateau"], ["23:31", "que faire si on me suit dans un couloir administratif"], ["23:46", "archives porte S-2 la lumière ne marche pas"]]}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_corbeille$jb$, $jb$document$jb$, 2, 7, $jb$Corbeille$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_ordinateur", "file": "trash", "style": "note", "title": "brouillon_non_envoye.txt", "blocks": [{"t": "p", "x": "Madame la Préfète,"}, {"t": "p", "x": "Je soupçonne un inspecteur principal du service, dont le nom commence par L et finit par ISSAGE, de couvrir une société écran."}, {"t": "p", "x": "Je n'ose pas écrire son nom en entier : on ne sait jamais qui fouille dans les corbeilles."}, {"t": "p", "x": "Respectueusement, Jean Binocle, stagiaire (toujours)"}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_complice$jb$, $jb$puzzle$jb$, 2, 8, $jb$Signalement interne$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_ordinateur", "input": "text", "placeholder": "Nom de famille", "prompt": "Formulaire de signalement (fictif) : qui, au sein du service, couvre la fraude ?", "wrong": "Le formulaire clignote en rouge : personne de ce nom ne tamponne les dossiers classés."}$jb$::jsonb, array[$jb$e1333f0efd68164829baac731a4c3cdced2898d5ac3156d512e1f94e78cb2d3e$jb$,$jb$7985a87896474472eaa1cf944976f7b1a7afb39cfa06455d09cfbb2f293baea4$jb$,$jb$99c1c8102397b28702291225f11cf50c2db58f11cac96047729bc7b0ea968ddd$jb$,$jb$974034b731bbd3c63853e6c543b47c5ec2b307584e30538ef1bdb90c9832448c$jb$]::text[], $jb${"cdb55c86bbce3358a33c19f9bcb868ad2d06871c50f6d7957065a665b34ae5cf": "Odile vole des croissants, pas des millions. Pas encore.", "fc3efafeb6912371a414331f3bfbb96cb0fd21e28d58c812a5b5457da13e9c98": "Odile vole des croissants, pas des millions. Pas encore.", "33adb9a429c639c2abb32e6951b9aafcd4b104eb0607d5609bf94a3b065b2898": "Odile vole des croissants, pas des millions. Pas encore.", "e356f86c979065c5854e1bb8f8112a1f8207e5f3643b3389355ecabec547ecff": "Accuser la victime : technique classique. Mais non.", "b9b00c0b737b714805ae5a8a2370d58ac0947bb9ba1a2d46c410ea6a1865561b": "Accuser la victime : technique classique. Mais non.", "621120806e7e0f637570a79abf15e5b6801b1bb3d3a34cc19da9f280532b5c03": "Moustache est un chat. Il ne tamponne rien, il dort dessus.", "6ca918f2af367e26b06cd9094e8feb4ec62e07b5132681d9e76349838e8624fa": "Bien vu, mais lui n'est pas au service. On cherche quelqu'un de l'intérieur."}$jb$::jsonb, array[$jb$Les initiales B.L. reviennent sur plusieurs tampons des archives.$jb$,$jb$Lisez la messagerie du poste de Jean, notamment le message envoyé « par erreur ».$jb$,$jb$Son nom de famille commence par L et finit par ISSAGE.$jb$]::text[], $jb$Signalement enregistré (fictivement). Bertrand Lissage, inspecteur principal, couvre la fraude. Mais où est Jean ?$jb$),
($jb$t_paie$jb$, $jb$trace$jb$, 2, 9, $jb$Bulletin de paie de Jean$jb$, $jb$/mes-bulletins$jb$, array[$jb$p_porte$jb$]::text[], $jb${"art": "payslip", "bonus": true, "doc": {"style": "officiel", "ref": "Document fictif — sans valeur", "title": "BULLETIN DE PAIE — BINOCLE Jean, stagiaire", "blocks": [{"t": "table", "head": ["Ligne", "Montant"], "rows": [["Salaire de base", "3,14 €"], ["Prime de curiosité", "0,00 €"], ["Retenue « croissants » (Odile)", "0,00 €"], ["NET À PAYER", "3,14 €"]]}, {"t": "margin", "x": "π. Comme le début du code de mon téléphone. Coïncidence ? Oui. Mais c'est joli."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_telephone$jb$, $jb$trace$jb$, 3, 1, $jb$Téléphone de Jean$jb$, $jb$/reglement$jb$, array[$jb$p_complice$jb$]::text[], $jb${"art": "phone", "doc": {"style": "postit", "title": "Derrière le règlement", "blocks": [{"t": "hand", "x": "Article 12 bis (ajouté au feutre) : il est interdit de cacher un téléphone derrière le règlement intérieur."}, {"t": "hand", "x": "— Jean, qui l'a fait quand même."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$o_telephone$jb$, $jb$objet$jb$, 3, 2, $jb$Téléphone de Jean$jb$, null, array[$jb$t_telephone$jb$]::text[], $jb${"icon": "smartphone", "desc": "Écran fissuré, coque en forme de lunettes."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_pin$jb$, $jb$puzzle$jb$, 3, 3, $jb$Code du téléphone$jb$, null, array[$jb$t_telephone$jb$]::text[], $jb${"parent": "o_telephone", "input": "code", "length": 4, "prompt": "Saisissez le code", "wrong": "Code incorrect. Le téléphone vibre d'un air désapprobateur."}$jb$::jsonb, array[$jb$657f07669a8fbdbaaf3b285be2e55098faac368f3932d3bd4a00a8605dc2c01a$jb$]::text[], $jb${}$jb$::jsonb, array[$jb$Jean a noté la formule dans la marge du rapport d'inspection (Archives S-2).$jb$,$jb$Machines (3), salariés (1), puis les deux derniers chiffres de la semaine S44.$jb$,$jb$3 · 1 · 44.$jb$]::text[], $jb$Déverrouillé. Fond d'écran : Jean, ses lunettes, et un croissant (le sien).$jb$),
($jb$d_telephone$jb$, $jb$document$jb$, 3, 4, $jb$Contenu du téléphone$jb$, null, array[$jb$p_pin$jb$]::text[], $jb${"parent": "o_telephone", "style": "phone", "sms": [{"with": "Maman", "msgs": [[0, "Tu manges bien ?"], [1, "Oui maman"], [0, "Tu as trouvé un vrai travail ?"], [1, "Je suis stagiaire aux impôts"], [0, "Donc non."]]}, {"with": "Odile (compta)", "msgs": [[0, "Mes croissants."], [0, "Jean."], [0, "JEAN."], [1, "Ce n'est pas moi !!"], [0, "Le chat a dit que c'était toi."]]}, {"with": "Numéro masqué", "msgs": [[0, "Arrête de fouiller dans le dossier Lavoir."], [1, "Qui est-ce ?"], [0, "Quelqu'un qui arrondit."], [0, "Jeudi. 23 h 47. Tu verras."]]}], "calls": [["Odile (compta)", "manqué ×7", "jeu. 09:00"], ["Numéro masqué", "entrant · 0:04", "jeu. 23:44"], ["Maman", "sortant · 12:31", "jeu. 19:02"], ["Service informatique", "manqué", "lun. 08:01"]], "contacts": [["Maman", "Répondre sinon elle appelle la Préfecture"], ["Odile Tampon", "NE PAS RÉPONDRE AVANT 10 H"], ["B. Lissage", "Inspecteur principal — ne pas faire confiance"], ["Gaston R.", "Gérant Lavoir Doré ? Rencontré une fois. Mains très propres."], ["Moustache", "Chat de la compta. Miaou."]], "voicemail": {"from": "Note vocale de Jean (pour lui-même)", "at": "jeu. 23:46", "x": "Il est 23 h 46. Je descends aux archives. Si quelqu'un écoute ça, c'est que j'avais raison, et que c'est une très mauvaise nouvelle. Le fourgon blanc est encore garé au parking du bas. J'ai pris la plaque en photo, mais j'ai bougé, évidemment. Le chiffre du milieu, c'est le même que le nombre de machines de la laverie. Bon. J'y vais. Si je reviens, je m'achète un croissant. Un vrai. Pas celui d'Odile."}, "notes": ["Courses : lunettes de rechange, croissants (les miens), courage.", "Le fil « Le Cercle » est protégé par le numéro de la facture qui m'a mis la puce à l'oreille.", "Ne jamais faire confiance à quelqu'un qui arrondit au million."], "gallery": [{"art": "van", "plate": "GS-7?7-RD", "caption": "Fourgon blanc, parking du bas. Flou. Merci mes mains."}, {"art": "boat", "caption": "Une péniche. Je ne sais plus pourquoi j'ai pris ça."}, {"art": "cat", "caption": "Moustache, suspect n° 1 du vol de croissants."}, {"art": "warehouse", "caption": "Entrepôt « Foncière Ravel ». Encore Ravel."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_sms_cercle$jb$, $jb$puzzle$jb$, 3, 5, $jb$Fil « Le Cercle »$jb$, null, array[$jb$p_pin$jb$]::text[], $jb${"parent": "o_telephone", "input": "code", "length": 4, "prompt": "Fil protégé. Code ?", "wrong": "Code refusé. Le fil reste verrouillé."}$jb$::jsonb, array[$jb$91c6f3022a978ef1898ca2711dd848e8182808bad410f8dce75db46667b14a9d$jb$]::text[], $jb${}$jb$::jsonb, array[$jb$Une note du téléphone parle d'une facture.$jb$,$jb$La facture mystérieuse des archives porte un numéro.$jb$,$jb$FA-7741.$jb$]::text[], $jb$Fil déverrouillé.$jb$),
($jb$d_sms_cercle$jb$, $jb$document$jb$, 3, 6, $jb$Le Cercle$jb$, null, array[$jb$p_sms_cercle$jb$]::text[], $jb${"parent": "o_telephone", "style": "thread", "with": "Le Cercle (groupe)", "note": "Jean Binocle a été ajouté au groupe par B. Lissage (par erreur).", "msgs": [["B. Lissage", "Le stagiaire a tout vu."], ["Gaston R.", "On s'en occupe jeudi. Le fourgon l'attendra au parking."], ["B. Lissage", "Et après ?"], ["Gaston R.", "Sur l'eau. Personne ne contrôle une péniche le jeudi soir."], ["B. Lissage", "Qui a ajouté le stagiaire à ce groupe ?"], ["", "— B. Lissage a retiré Jean Binocle du groupe —"]]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_plaque$jb$, $jb$puzzle$jb$, 3, 7, $jb$Plaque du fourgon$jb$, null, array[$jb$p_pin$jb$]::text[], $jb${"parent": "o_telephone", "input": "text", "placeholder": "AA-000-AA", "prompt": "Complétez la plaque du fourgon blanc (photo floue de la galerie).", "wrong": "Aucun fourgon blanc ne correspond à cette plaque dans le fichier (fictif)."}$jb$::jsonb, array[$jb$bbe1d4d421bb5b3c7fbcd953d2851ffac2c3b12218e73c2bcb51c50e29a19f71$jb$]::text[], $jb${"a08641f7eae08912f0f3546f06d64d13254f88c824fe35e1aeb3468f8a0fbd2b": "Le chiffre du milieu ne vient pas de nulle part. Écoutez Jean.", "6a75558871fc8f0dc04a29c1978d43945678daef96ee526e650bd34cab5976a6": "Proche, mais Jean parle des machines, pas des sucres d'Odile."}$jb$::jsonb, array[$jb$La photo du fourgon est floue : il manque un chiffre.$jb$,$jb$Écoutez la messagerie vocale de Jean.$jb$,$jb$Le chiffre manquant est le nombre de machines de la laverie : 3.$jb$]::text[], $jb$Plaque identifiée : GS-737-RD. Le fourgon a été vu partir vers la Seine.$jb$),
($jb$t_carnet$jb$, $jb$trace$jb$, 4, 1, $jb$Carnet de Jean$jb$, $jb$/disponibilites$jb$, array[$jb$p_plaque$jb$]::text[], $jb${"art": "notebook", "doc": {"style": "postit", "title": "Coincé dans le planning", "blocks": [{"t": "hand", "x": "Un carnet était coincé dans le planning des disponibilités."}, {"t": "hand", "x": "Jean était disponible… pour se faire enlever, visiblement."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$o_carnet$jb$, $jb$objet$jb$, 4, 2, $jb$Carnet de Jean$jb$, null, array[$jb$t_carnet$jb$]::text[], $jb${"icon": "book", "desc": "Couverture en cuir, taches de café, une page arrachée."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_carnet$jb$, $jb$document$jb$, 4, 3, $jb$Carnet de Jean$jb$, null, array[$jb$t_carnet$jb$]::text[], $jb${"parent": "o_carnet", "style": "carnet", "pages": [{"blocks": [{"t": "h", "x": "Carnet de Jean Binocle"}, {"t": "hand", "x": "Si trouvé : NE PAS rendre au bureau 404. Merci."}, {"t": "doodle", "art": "glasses"}]}, {"blocks": [{"t": "hand", "x": "Jour 1 — Lavoir Doré. 3 machines. 2,4 millions. Je ne dors plus."}, {"t": "hand", "x": "Jour 2 — B.L. m'a demandé si « j'aimais les archives ». Ton menaçant."}, {"t": "hand", "x": "Jour 3 — Odile m'accuse encore pour les croissants. C'est Moustache. J'ai des preuves (des miettes)."}]}, {"blocks": [{"t": "mirror", "x": "Ils se retrouvent sur l'eau, le jeudi soir."}, {"t": "margin", "x": "Écrit à l'envers, au cas où. Un miroir aide."}]}, {"blocks": [{"t": "hand", "x": "Code de César. Décalage : 3, comme les machines."}, {"t": "cipher", "x": "OH OLHX SRUWH XQ QRP G'LPSRW"}, {"t": "puzzle", "key": "p_cesar"}]}, {"blocks": [{"t": "hand", "x": "Légende de mes symboles :"}, {"t": "table", "head": ["Symbole", "Lettre"], "rows": [["☂", "A"], ["☕", "B"], ["✂", "C"], ["✉", "D"], ["⚓", "E"], ["✈", "F"], ["☀", "G"], ["♣", "H"]]}, {"t": "hand", "x": "Leur secteur sur la carte : ⚓, puis le nombre de pattes de Moustache, plus une."}, {"t": "margin", "x": "Moustache a 4 pattes. Je les ai comptées. Deux fois."}]}, {"blocks": [{"t": "hand", "x": "Pour moi plus tard :"}, {"t": "reveal", "label": "Ligne écrite au crayon : frotter pour révéler", "x": "Le nom de ceux qui arrondissent tout ouvre mon dossier PREUVES, sur mon poste."}]}, {"blocks": [{"t": "torn", "x": "Une page a été arrachée. On devine des traces de stylo dans la reliure…", "key": "d_carnet_dechire"}]}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_cesar$jb$, $jb$puzzle$jb$, 4, 4, $jb$Code de César$jb$, null, array[$jb$t_carnet$jb$]::text[], $jb${"parent": "o_carnet", "inline": true, "input": "text", "placeholder": "Message déchiffré", "prompt": "Déchiffrez le message de Jean.", "wrong": "Ça ne veut rien dire. Ou alors en dialecte fiscal."}$jb$::jsonb, array[$jb$570108d2a374259c491579c87f51ccbf81235b6a56e57be0390fbf61e1ddfdf8$jb$,$jb$9e73a11e48f61e289fad48a021c747d96f7705216450583591f3e15a3025ce8d$jb$,$jb$0376c84a5d432547ff9489d67bc1e11289c1ef01462bea3f8cb64eb774930993$jb$,$jb$13ac4c6e55257a85ec259dfb61ff77b8639952b49cda29992d53eb4bd7b62e5d$jb$,$jb$5e57b7156e5d104eb49c20ecc4af0b4b51aac087aa6ad5cccc29232a4fd47aa8$jb$]::text[], $jb${}$jb$::jsonb, array[$jb$Chaque lettre a été décalée de 3 rangs dans l'alphabet.$jb$,$jb$Reculez de 3 rangs : O → L, H → E…$jb$,$jb$La phrase commence par « LE LIEU PORTE… ».$jb$]::text[], $jb$« Le lieu porte un nom d'impôt. » En tournant la page, quelque chose tombe de la reliure.$jb$),
($jb$d_carnet_dechire$jb$, $jb$document$jb$, 4, 5, $jb$Page arrachée$jb$, null, array[$jb$p_cesar$jb$]::text[], $jb${"parent": "o_carnet", "style": "manuscrit", "title": "Page arrachée (retrouvée dans la reliure)", "blocks": [{"t": "hand", "x": "Le registre du port, je l'ai glissé derrière l'organigramme."}, {"t": "hand", "x": "Personne ne regarde jamais l'organigramme. Même pas ceux qui sont dessus."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_preuves$jb$, $jb$puzzle$jb$, 4, 6, $jb$Dossier PREUVES$jb$, null, array[$jb$t_carnet$jb$]::text[], $jb${"parent": "o_ordinateur", "input": "text", "placeholder": "Mot clé", "prompt": "Dossier PREUVES verrouillé. Mot clé ?", "wrong": "Accès refusé. Le dossier PREUVES reste fermé."}$jb$::jsonb, array[$jb$3bc914d1a9ad624ec53657412b672783073dfe36c94cebec0214135ae6e02ccb$jb$,$jb$e507b56deb4edb0f912c32af9efd1d02a92bf2b557ffe65d0d20af3af00e7e48$jb$,$jb$0d2e7dd4491e0512530129fe1df108bf716256360bc24f6b3b073bdc40c555b1$jb$,$jb$a34109469f53ddef199f0e83b59d17e82d956cf36f9dfb2c204a8e4a142417eb$jb$]::text[], $jb${"31427ffb931cbda377bc64a66ceb83a5f93c7a7933069486627f92d03a1bd480": "Bonne intuition, mauvais mot clé. Jean parle de « ceux qui arrondissent tout »."}$jb$::jsonb, array[$jb$Le carnet contient une ligne écrite au crayon : frottez-la.$jb$,$jb$« Ceux qui arrondissent tout » : qui a émis la facture mystérieuse ?$jb$,$jb$Le nom de la société sur la facture FA-7741 (sans « Consulting »).$jb$]::text[], $jb$Dossier PREUVES ouvert.$jb$),
($jb$d_preuves$jb$, $jb$document$jb$, 4, 7, $jb$Dossier PREUVES$jb$, null, array[$jb$p_preuves$jb$]::text[], $jb${"parent": "o_ordinateur", "file": "folder", "style": "officiel", "ref": "Rassemblé par J. Binocle", "title": "DOSSIER PREUVES", "blocks": [{"t": "h", "x": "Extrait du registre du commerce (fictif) — LAVOIR DORÉ SARL"}, {"t": "kv", "rows": [["Gérant", "Gaston RAVEL"], ["Associé principal", "SCI CERCLE ARRONDI"], ["Siège", "rue de la Lessive (fictive), Paris"]]}, {"t": "h", "x": "Mouvements bancaires relevés"}, {"t": "table", "head": ["De", "Vers", "Montant"], "rows": [["Lavoir Doré SARL", "Cercle Arrondi Consulting", "2 399 999 €"], ["Cercle Arrondi Consulting", "SCI Cercle Arrondi", "2 159 999 €"], ["SCI Cercle Arrondi", "« B. L. » — commission", "240 000 €"]]}, {"t": "h", "x": "Patrimoine de la SCI CERCLE ARRONDI"}, {"t": "list", "items": ["Un entrepôt (Foncière Ravel)", "Une péniche amarrée sur la Seine (nom non précisé dans l'acte)"]}, {"t": "margin", "x": "Société écran. L'argent de la laverie part en « conseil » et finit sur l'eau."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$o_carte$jb$, $jb$objet$jb$, 5, 1, $jb$Carte de Paris$jb$, null, array[$jb$p_cesar$jb$,$jb$p_preuves$jb$]::text[], $jb${"icon": "map", "desc": "Annotée par Jean. Quadrillée de A à H et de 1 à 6."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_registre$jb$, $jb$trace$jb$, 5, 2, $jb$Registre du port$jb$, $jb$/organigramme$jb$, array[$jb$p_cesar$jb$]::text[], $jb${"art": "register", "doc": {"style": "registre", "ref": "Capitainerie (fictive) du port de Paris", "title": "REGISTRE DES AMARRAGES — extrait", "blocks": [{"t": "table", "head": ["Bateau", "Propriétaire", "Quai", "Secteur", "Présence"], "rows": [["Le Bateau-Lavoir", "Atelier des Peintres du Dimanche", "Quai de Conti", "C3", "jeudi"], ["La Taxe d'Habitation", "Croisières Mouette", "Quai de Bercy", "F6", "jeudi"], ["Le Polaris", "Vedettes Lumière", "Quai de la Rapée", "E5", "jeudi"], ["La Niche Fiscale", "M. Médor (particulier)", "Quai de la Rapée", "E5", "dimanche"], ["La Retenue à la Source", "SCI Cercle Arrondi", "Quai de la Rapée", "E5", "jeudi"], ["L'Optimiste", "Club nautique", "Quai Saint-Bernard", "D4", "samedi"]]}, {"t": "margin", "x": "Je soupçonne l'un d'eux de servir de bureau flottant au Cercle."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_bureau404$jb$, $jb$lieu$jb$, 5, 10, $jb$Préfecture — Bureau 404$jb$, null, '{}'::text[], $jb${"parent": "o_carte", "sector": "C2", "x": 270, "y": 160, "type": "building", "desc": "Le bureau de Jean. Vide. Une plante en souffrance."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_archives$jb$, $jb$lieu$jb$, 5, 11, $jb$Archives S-2$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_carte", "sector": "C2", "x": 235, "y": 185, "type": "building", "desc": "Dernière position connue de Jean (jeudi, 23 h 47)."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_lavoir$jb$, $jb$lieu$jb$, 5, 12, $jb$Laverie Lavoir Doré$jb$, null, array[$jb$p_porte$jb$]::text[], $jb${"parent": "o_carte", "sector": "B4", "x": 150, "y": 350, "type": "shop", "desc": "3 machines, dont une en panne. Aucun client. 2,4 M€ de chiffre d'affaires."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_parking$jb$, $jb$lieu$jb$, 5, 13, $jb$Parking souterrain$jb$, null, array[$jb$p_sms_cercle$jb$]::text[], $jb${"parent": "o_carte", "sector": "D2", "x": 350, "y": 130, "type": "parking", "desc": "Le fourgon y attendait Jean jeudi soir."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_entrepot$jb$, $jb$lieu$jb$, 5, 14, $jb$Entrepôt Foncière Ravel$jb$, null, array[$jb$p_preuves$jb$]::text[], $jb${"parent": "o_carte", "sector": "G2", "x": 650, "y": 150, "type": "warehouse", "desc": "Propriété de la SCI Cercle Arrondi."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_bateau_lavoir$jb$, $jb$lieu$jb$, 5, 15, $jb$Le Bateau-Lavoir$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "C3", "x": 250, "y": 280, "type": "boat", "desc": "Atelier des Peintres du Dimanche · jeudi"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_optimiste$jb$, $jb$lieu$jb$, 5, 16, $jb$L'Optimiste$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "D4", "x": 360, "y": 370, "type": "boat", "desc": "Club nautique · samedi"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_polaris$jb$, $jb$lieu$jb$, 5, 17, $jb$Le Polaris$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "E5", "x": 415, "y": 470, "type": "boat", "desc": "Vedettes Lumière · jeudi"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_niche$jb$, $jb$lieu$jb$, 5, 18, $jb$La Niche Fiscale$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "E5", "x": 450, "y": 445, "type": "boat", "desc": "M. Médor · dimanche"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_retenue$jb$, $jb$lieu$jb$, 5, 19, $jb$La Retenue à la Source$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "E5", "x": 480, "y": 480, "type": "boat", "desc": "SCI Cercle Arrondi · jeudi"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$l_taxe$jb$, $jb$lieu$jb$, 5, 20, $jb$La Taxe d'Habitation$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "sector": "F6", "x": 560, "y": 545, "type": "boat", "desc": "Croisières Mouette · jeudi"}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_lieu$jb$, $jb$puzzle$jb$, 5, 30, $jb$Localiser Jean$jb$, null, array[$jb$t_registre$jb$]::text[], $jb${"parent": "o_carte", "input": "map", "prompt": "Choisissez le lieu où Jean est retenu, puis confirmez.", "wrong": "Rien ici. Relisez vos indices : sur l'eau, le jeudi, un nom d'impôt, un secteur précis."}$jb$::jsonb, array[$jb$5b780470754a15e63631105cc9bdbb059b4007d3f2ff2c3c44ea6f73321a6de2$jb$]::text[], $jb${"777507f4d8cc8ee90d69ce99d3542ebc6225ab5b6c1ede5b72b86cc8ad45524c": "Le bureau 404 est… introuvable. Comme Jean. Il n'y est pas.", "f3853bc970f221933292dff9c9083a7e5bb76e41be887a8b845ab677f1297b71": "Jean y est passé jeudi à 23 h 47. Il n'y est plus.", "01f73d6a645cefde0bc3ae7d467d2ccddb53e01947be58a43d6655931b5b86a4": "La laverie lave beaucoup d'argent, mais aucun stagiaire.", "870db52b0fa57bf1454595a4b191e1595cf6f8fee3a38bf16d21e18163e91e6d": "Le fourgon est parti. Il ne reste qu'une tache d'huile et un croissant écrasé.", "59f808d0627d449f8023c39b4b351153759e6c2eed26926f725f8e6639242317": "L'entrepôt est vide. Ça sent la poussière, pas la Seine.", "7b649fe2267a1c5772e1decead429facad9bb6edb8448335b78119847abf63f7": "Des peintres du dimanche. Ils peignent, ils ne séquestrent pas. Et ce n'est pas le bon secteur.", "da8477f38a239f3a40dd2d726b9336568cbc7c385329c63014ce94461f7eb1b3": "Trop optimiste : mauvais secteur, mauvais jour.", "5ab73959a330049657207d78a5c7275ab35e31dd63bd690c0992d4867fda13bc": "Bon secteur, bon jour… mais « Polaris » n'est pas un impôt. Sauf réforme surprise.", "ca4e99ca982def56446e37ddc0be3ad7d99f8abab5889c8925a8952cc0e24a9f": "Une niche fiscale n'est pas un impôt, et ce bateau ne sort que le dimanche. Médor est innocent.", "b1ee7d6a36d268ca1f92f3c9b4b27602659f002ef874a72b8a232a63cf7af6f5": "Un nom d'impôt, un jeudi… mais secteur F6. Jean a noté un autre secteur."}$jb$::jsonb, array[$jb$Rassemblez les indices du carnet : sur l'eau (miroir), le jeudi, un nom d'impôt (César), un secteur (symboles).$jb$,$jb$Les symboles du carnet donnent le secteur E5.$jb$,$jb$Seul un bateau du secteur E5 porte un nom d'impôt et vient le jeudi.$jb$]::text[], $jb$Péniche « La Retenue à la Source », quai de la Rapée. Jean est là.$jb$),
($jb$o_dossier$jb$, $jb$objet$jb$, 6, 1, $jb$Dossier d'intervention$jb$, null, array[$jb$p_lieu$jb$]::text[], $jb${"icon": "folder", "desc": "À compléter avant tout appel."}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$d_dernier_message$jb$, $jb$document$jb$, 6, 2, $jb$Dernier message de Jean$jb$, null, array[$jb$p_lieu$jb$]::text[], $jb${"parent": "o_dossier", "style": "transmission", "title": "MESSAGE PROGRAMMÉ — J. BINOCLE", "blocks": [{"t": "p", "x": "Si vous recevez ceci, c'est que vous m'avez presque trouvé. Je suis sur la péniche. Ils m'ont laissé mon vieux téléphone de stagiaire : ils pensaient qu'il ne marchait plus. Il ne marche plus, d'ailleurs. Sauf ce message programmé."}, {"t": "p", "x": "Voici l'affaire. LAVOIR DORÉ SARL est une société écran. Ses « charges » sont payées au CERCLE ARRONDI, qui reverse l'argent à la SCI propriétaire de la péniche. Le gérant de la laverie (son nom est dans mon dossier PREUVES) organise tout."}, {"t": "p", "x": "Au service, l'homme aux tampons « B.L. » classe les contrôles sans suite et touche sa commission."}, {"t": "p", "x": "Odile n'a rien à voir avec tout ça. Elle est juste insupportable avec ses croissants."}, {"t": "p", "x": "Constituez un dossier propre, citez les bonnes personnes, et appelez les forces de l'ordre. Pas Odile."}, {"t": "sign", "x": "J."}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_suspects$jb$, $jb$puzzle$jb$, 6, 3, $jb$Personnes à citer$jb$, null, array[$jb$p_lieu$jb$]::text[], $jb${"parent": "o_dossier", "input": "multi", "prompt": "Cochez les personnes impliquées dans la fraude et l'enlèvement.", "choices": [["lissage", "Bertrand Lissage — inspecteur principal"], ["ravel", "Gaston Ravel — gérant de Lavoir Doré"], ["tampon", "Odile Tampon — comptabilité"], ["moustache", "Moustache — chat de la compta"], ["binocle", "Jean Binocle — stagiaire"]], "wrong": "Le procureur (fictif) lève un sourcil : le dossier ne tient pas. Relisez les preuves."}$jb$::jsonb, array[$jb$95e3bfaf6863deea5db8a9e6c8033d09fa17867ea59c5a77093fed06e30524be$jb$]::text[], $jb${"80f591195913d4d0fe979b4194237845e3247d2794d6944caf446346fc99022d": "Il manque quelqu'un : qui gère la société écran ?", "99fac847ac7d9b89dfcc5dacf3f548d377b3fa77a1ef046f30697e184100acd7": "Il manque le complice à l'intérieur du service.", "667082f79165f3bb14401d78896837e07a93b57a958331b546a537bf89f5a17a": "Odile vole des croissants, pas des millions. Retirez-la du dossier.", "e73eb2ce1faa9d80e6febadb677d303404e3cef9575550d4febf7d6a5214131a": "Moustache a un alibi solide : il dormait sur l'imprimante.", "5766b866f683702ef567dc14e007972368a8c767675dca874f9198ec9f80a634": "Jean est la victime. Le citer comme suspect serait vexant."}$jb$::jsonb, array[$jb$Le dernier message de Jean résume l'affaire.$jb$,$jb$Le gérant de la laverie apparaît dans le dossier PREUVES.$jb$,$jb$Deux personnes : le gérant de la société écran et l'inspecteur aux tampons B.L.$jb$]::text[], $jb$Dossier d'intervention complet.$jb$),
($jb$d_dossier$jb$, $jb$document$jb$, 6, 4, $jb$Dossier d'intervention$jb$, null, array[$jb$p_suspects$jb$]::text[], $jb${"parent": "o_dossier", "style": "officiel", "ref": "OPÉRATION JEAN BINOCLE — DOSSIER CLASSIFIÉ", "title": "DOSSIER D'INTERVENTION", "blocks": [{"t": "kv", "rows": [["Victime", "Jean BINOCLE, stagiaire aux Finances publiques (bureau 404)"], ["Lieu de détention", "Péniche « La Retenue à la Source », quai de la Rapée, secteur E5"], ["Véhicule utilisé", "Fourgon blanc GS-737-RD"], ["Personnes en cause", "Gaston RAVEL (gérant de LAVOIR DORÉ SARL) · Bertrand LISSAGE (inspecteur principal)"], ["Niveau d'urgence", "ÉLEVÉ — victime retenue depuis jeudi, 23 h 47"]]}, {"t": "h", "x": "Éléments de preuve"}, {"t": "list", "items": ["Déclaration S44 : 2,4 M€ pour 3 machines", "Facture FA-7741 du Cercle Arrondi", "Courriel « TR: Le stagiaire » de B. Lissage", "Fil de messages « Le Cercle »", "Mouvements bancaires du dossier PREUVES", "Registre des amarrages"]}, {"t": "h", "x": "Résumé"}, {"t": "p", "x": "LAVOIR DORÉ SARL sert de société écran : ses charges fictives sont versées au CERCLE ARRONDI puis à la SCI propriétaire de la péniche. B. Lissage classait les contrôles en échange d'une commission. Jean Binocle a découvert l'anomalie et a été enlevé jeudi soir."}, {"t": "stamp", "x": "PRÊT À TRANSMETTRE", "tone": "blue"}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$t_notif$jb$, $jb$trace$jb$, 6, 5, $jb$Notification étrange$jb$, $jb$/notifications$jb$, array[$jb$p_lieu$jb$]::text[], $jb${"art": "notif", "bonus": true, "doc": {"style": "postit", "title": "Notification (fictive)", "blocks": [{"t": "hand", "x": "« Le Cercle » a tenté de vous retirer de son groupe."}, {"t": "hand", "x": "Vous n'étiez pas dans le groupe. Ils paniquent."}]}}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$o_appel$jb$, $jb$objet$jb$, 7, 1, $jb$Ligne d'urgence (simulation)$jb$, null, array[$jb$p_suspects$jb$]::text[], $jb${"icon": "phone-call", "desc": "Simulation : aucun appel réel.", "operator": "Brigadier Lucette Moreau", "script": [{"say": "Centre d'appels (fictif) de la Préfecture, Brigadier Lucette Moreau. Je vous écoute… pardon, je finis mon sandwich.", "choices": [["go", "Je signale un enlèvement."], ["pizza", "Je voudrais commander une pizza."]], "retry": {"pizza": "Ce n'est pas le bon numéro, mais j'apprécie l'initiative. Je vous réécoute."}}, {"say": "Un enlèvement ? Je pose mon sandwich. Qui a été enlevé ?", "field": "victime", "choices": [["jean", "Jean Binocle, stagiaire aux impôts"], ["odile", "Odile Tampon, comptabilité"], ["moustache", "Moustache, le chat de la compta"]]}, {"say": "Noté. Où se trouve la victime ?", "field": "lieu", "from": "lieux"}, {"say": "Un véhicule a-t-il été utilisé ?", "field": "plaque", "choices": [["GS777RD", "Fourgon blanc GS-777-RD"], ["GS737RD", "Fourgon blanc GS-737-RD"], ["GS747RD", "Fourgon blanc GS-747-RD"]]}, {"say": "Très bien. Vous avez des éléments ?", "choices": [["send", "Je vous transmets le dossier d'intervention."]]}]}$jb$::jsonb, '{}'::text[], $jb${}$jb$::jsonb, '{}'::text[], null),
($jb$p_appel$jb$, $jb$puzzle$jb$, 7, 2, $jb$Transmission aux forces de l'ordre$jb$, null, array[$jb$p_suspects$jb$]::text[], $jb${"parent": "o_appel", "input": "call", "wrong": "Hmm. Mes collègues vont arriver sur place et ne trouver que des canards. Vérifiez votre dossier et rappelez-moi."}$jb$::jsonb, array[$jb$01793c4dcea871cf1d6a8da4a5f1559db8d376d390285ddf88687a8a4295f015$jb$]::text[], $jb${}$jb$::jsonb, array[$jb$Reprenez le dossier d'intervention : tout y est.$jb$,$jb$Lieu : la péniche. Véhicule : la plaque complète. Victime : Jean.$jb$,$jb$Péniche « La Retenue à la Source », GS-737-RD, Jean Binocle.$jb$]::text[], $jb$Dossier reçu. J'envoie une unité immédiatement. Bravo, vraiment. (Et ne dites rien à Odile pour le sandwich.)$jb$);
