-- Opération Jean Binocle : activation, progression contrôlée côté serveur,
-- isolement par personne, limitation des essais, quitter / recommencer.
create temp table u as select tests.create_user('Enqueteur JB', '100000000000000651') as ag, tests.create_user('Autre JB', '100000000000000652') as ag2,
  tests.create_user('Citoyen JB', '100000000000000653') as cit;
grant select on u to authenticated;
select tests.approve((select ag from u), array['calendar.read']);
select tests.approve((select ag2 from u), array['calendar.read']);
select tests.approve((select cit from u)); update public.profiles set access_kind = 'entreprise' where id = (select cit from u);

-- Non-personnel : aucun accès.
select tests.login((select cit from u));
select tests.ok((public.jb_state() ->> 'eligible')::boolean = false, 'hors personnel : non éligible');
select tests.throws($$select public.jb_activate('JEAN BINOCLE')$$, 'hors personnel : activation refusée', '42501');
select tests.logout();

select tests.login((select ag from u));
select tests.ok((public.jb_state() ->> 'active')::boolean = false, 'aucune progression avant activation');
select tests.throws($$select public.jb_discover('t_note')$$, 'opération inactive : rien à découvrir', '42501');
select tests.ok((public.jb_activate('mauvais code') ->> 'ok')::boolean = false, 'activation : mauvais identifiant');
select tests.ok((public.jb_activate('Jean Binocle') ->> 'ok')::boolean, 'activation : identifiant vérifié côté serveur');
select tests.ok((select count(*) from public.jb_progress where user_id = auth.uid()) = 1, 'progression créée');

-- Le navigateur ne reçoit ni réponses ni contenus verrouillés.
select tests.ok(not (public.jb_state()::text ~ '"answers"|"feedback"'), 'aucune réponse ni retour de fausse piste dans l''état');
select tests.ok(not (public.jb_state()::text like '%Code de mon téléphone%'), 'document des archives non envoyé avant déblocage');
select tests.ok(not (public.jb_state()::text like '%calendrier%'), 'indice suivant (agenda) non envoyé avant découverte de la note');
select tests.ok(not (public.jb_state() -> 'nodes' @> '[{"key":"t_note","content":{"doc":{}}}]'), 'contenu d''un indice non découvert masqué');

-- Ordre imposé : impossible de sauter des étapes.
select tests.throws($$select public.jb_discover('t_agenda')$$, 'indice verrouillé : refus', '22023');
select tests.throws($$select public.jb_solve('p_porte', '4404')$$, 'énigme verrouillée : refus', '22023');
select tests.throws($$select public.jb_view('d_rapport')$$, 'document verrouillé : refus', '22023');

-- Chapitre 1.
select from public.jb_discover('t_note');
select from public.jb_discover('t_agenda');
select tests.ok((public.jb_solve('p_porte', '1234') ->> 'ok')::boolean = false, 'mauvais code refusé');
select tests.ok((public.jb_solve('p_porte', '4404') ->> 'ok')::boolean, 'code de la porte S-2');
select tests.ok((select chapter = 2 and chapters_done = '{1}' and items @> '{o_archives,o_ordinateur}' and codes @> '{p_porte}' from public.jb_progress where user_id = auth.uid()),
  'chapitre 2 : archives et poste de Jean récupérés');
select tests.ok(public.jb_state()::text like '%Code de mon téléphone%', 'documents des archives débloqués');
select from public.jb_view('d_rapport');

-- Fausse piste + aide.
select tests.ok((public.jb_solve('p_complice', 'Odile Tampon') ->> 'false_lead')::boolean, 'fausse piste reconnue');
select from public.jb_hint('p_complice');
select tests.ok(jsonb_array_length((select x -> 'hints' from jsonb_array_elements(public.jb_state() -> 'nodes') x where x ->> 'key' = 'p_complice')) = 1, 'aide révélée une par une');
select tests.ok((public.jb_solve('p_complice', 'lissage') ->> 'ok')::boolean, 'complice identifié (accents et casse ignorés)');

-- Chapitres 3 à 7.
select from public.jb_discover('t_telephone');
select tests.ok((public.jb_solve('p_pin', '3144') ->> 'ok')::boolean, 'téléphone déverrouillé');
select tests.ok((public.jb_solve('p_sms_cercle', '7741') ->> 'ok')::boolean, 'fil du Cercle déverrouillé');
select tests.ok((public.jb_solve('p_plaque', 'gs-737-rd') ->> 'ok')::boolean, 'plaque complétée');
select from public.jb_discover('t_carnet');
select tests.ok((public.jb_solve('p_cesar', 'Le lieu porte un nom d''impôt') ->> 'ok')::boolean, 'César déchiffré');
select tests.ok((public.jb_solve('p_preuves', 'Cercle Arrondi') ->> 'ok')::boolean, 'dossier PREUVES ouvert');
select from public.jb_discover('t_registre');
select tests.ok((public.jb_solve('p_lieu', 'l_polaris') ->> 'ok')::boolean = false, 'carte : mauvais lieu');
select tests.ok((public.jb_solve('p_lieu', 'l_retenue') ->> 'ok')::boolean, 'Jean localisé');
select tests.ok((public.jb_solve('p_suspects', 'lissage,ravel,tampon') ->> 'ok')::boolean = false, 'dossier : Odile écartée');
select tests.ok((public.jb_solve('p_suspects', 'lissage,ravel') ->> 'ok')::boolean, 'dossier d''intervention complet');
select tests.ok((public.jb_solve('p_appel', 'l_retenue|GS737RD|odile') ->> 'ok')::boolean = false, 'appel : mauvaises informations');
select tests.ok((public.jb_solve('p_appel', 'l_retenue|GS737RD|jean') ->> 'ok')::boolean, 'appel transmis');
select tests.ok((select status = 'termine' and finished_at is not null and badge = 'or' and chapter = 8 from public.jb_progress where user_id = auth.uid()), 'opération terminée, badge attribué');
select tests.ok((public.jb_badge() ->> 'badge') = 'or', 'badge visible sur le profil');
select tests.ok(public.jb_state()::text like '%Les impôts, c''est terminé pour moi%', 'épilogue débloqué');

-- Aucune écriture directe, aucune lecture de la progression d'autrui.
select tests.throws($$update public.jb_progress set status = 'termine'$$, 'écriture directe interdite', '42501');
select tests.throws($$insert into public.jb_progress(user_id) values (auth.uid())$$, 'insertion directe interdite', '42501');
select tests.throws($$select * from private.jb_nodes$$, 'scénario illisible directement', '42501');
select tests.throws($$select * from public.jb_attempts$$, 'essais illisibles', '42501');
select tests.logout();

select tests.login((select ag2 from u));
select tests.ok((select count(*) from public.jb_progress) = 0, 'RLS : progression d''autrui invisible');
select tests.ok(public.jb_badge() is null, 'pas de badge sans opération terminée');
select from public.jb_activate('binocle');
-- Limitation des essais (12 par tranche de 5 minutes).
select from public.jb_discover('t_note'); select from public.jb_discover('t_agenda');
do $$ begin for i in 1..12 loop perform public.jb_solve('p_porte', '0000'); end loop; end $$;
select tests.throws($$select public.jb_solve('p_porte', '4404')$$, 'trop d''essais : pause imposée', '54000');
-- Recommencer : progression remise à zéro.
select tests.ok((public.jb_reset() -> 'progress' -> 'found') = '[]'::jsonb, 'recommencer depuis le début');
select tests.ok((select found = '{}' and chapter = 1 from public.jb_progress where user_id = auth.uid()), 'progression réinitialisée');
select tests.logout();

-- Quitter le mode (côté site) ne touche pas la progression : elle reste en base.
select tests.ok((select count(*) from public.jb_progress where user_id = (select ag from u) and status = 'termine') = 1, 'progression conservée');
