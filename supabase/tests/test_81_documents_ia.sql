-- Générateur de documents : rédaction IA de tout type de document
create temp table u as select tests.create_user('Gestionnaire', '100000000000000091') as mgr, tests.create_user('Rédacteur', '100000000000000092') as writer,
  tests.create_user('Autre', '100000000000000093') as other, tests.create_user('Sans droit', '100000000000000094') as nobody;
grant select on u to authenticated;
select tests.approve((select mgr from u), array['docgen.manage']);
select tests.approve((select writer from u), array['docgen.use']);
select tests.approve((select other from u), array['docgen.use']);
select tests.approve((select nobody from u));
create temp table k(d uuid); grant all on k to authenticated;

-- Droits et contexte
select tests.login((select nobody from u));
select tests.throws($$select public.document_ai_begin()$$, 'sans droit : refusé', '42501');
select tests.throws($$select public.ai_document_save(null, 'Note', 'T', '{"corps": "x"}')$$, 'sans droit : enregistrement refusé', '42501');
select tests.logout();

select tests.login((select writer from u));
select tests.ok((public.document_ai_begin() ->> 'today') ~ '^\d{4}-\d{2}-\d{2}$', 'contexte : date du jour');
select tests.ok((public.document_ai_begin() -> 'auteur' ->> 'nom') is not null, 'contexte : nom du rédacteur');
select tests.ok(public.document_ai_begin() ? 'context', 'contexte RP transmis');

-- Enregistrement et validation
select tests.throws($$select public.ai_document_save(null, 'Note', '', '{"corps": "x"}')$$, 'titre obligatoire', '22023');
select tests.throws($$select public.ai_document_save(null, 'Note', 'T', '{"corps": " "}')$$, 'document vide refusé', '22023');
select tests.throws($$select public.ai_document_save(null, 'Note', 'T', '[1]')$$, 'contenu non objet refusé', '22023');
insert into k select public.ai_document_save(null, 'Note de service', 'Tenue réglementaire', '{"intitule": "NOTE DE SERVICE", "corps": "# Rappel\nLa tenue est obligatoire."}');
select tests.ok((select ref like 'DR-%' and doc_type = 'Note de service' and created_by_name is not null from public.ai_documents where id = (select d from k)), 'document enregistré avec référence');
select public.ai_document_save((select d from k), 'Note de service', 'Tenue réglementaire (v2)', '{"corps": "Texte modifié"}');
select tests.ok((select title = 'Tenue réglementaire (v2)' and content ->> 'corps' = 'Texte modifié' and updated_by_name is not null from public.ai_documents where id = (select d from k)), 'document modifié par son auteur');
select tests.logout();

-- Visibilité : autre rédacteur non, gestionnaire oui
select tests.login((select other from u));
select tests.ok((select count(*) from public.ai_documents) = 0, 'un autre rédacteur ne voit pas le document');
select tests.throws($$select public.ai_document_save((select d from k), 'Note', 'Piraté', '{"corps": "x"}')$$, 'un autre rédacteur ne peut pas le modifier', '42501');
select tests.throws($$select public.ai_document_delete((select d from k))$$, 'ni le retirer', '42501');
select tests.logout();
select tests.login((select mgr from u));
select tests.ok((select count(*) from public.ai_documents) = 1, 'le gestionnaire voit le document');
select tests.logout();

-- Limite horaire
select tests.login((select writer from u));
do $$ begin perform public.document_ai_begin() from generate_series(1, 27); end $$;
select tests.throws($$select public.document_ai_begin()$$, '30 rédactions par heure au plus', '54000');

-- Retrait : conservé mais masqué
select public.ai_document_delete((select d from k), 'Doublon');
select tests.ok((select count(*) from public.ai_documents) = 0, 'document retiré masqué');
select tests.throws($$delete from public.ai_documents$$, 'aucune suppression physique');
select tests.logout();
select tests.ok((select deleted_reason = 'Doublon' from public.ai_documents where id = (select d from k)), 'retrait tracé');
