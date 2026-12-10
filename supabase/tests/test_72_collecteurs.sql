-- Collecteurs d'un convoyeur de fonds : accès aux seules collectes, ajoutés par le dirigeant.
create temp table u as select tests.create_user('Admin', '100000000000000071') as admin, tests.create_user('Patron', '500000000000000071') as boss,
  tests.create_user('Dirigeant convoyeur', '500000000000000072') as lead, tests.create_user('Collecteur', '500000000000000073') as col;
grant select on u to authenticated;
select tests.approve((select admin from u), array['companies.manage', 'finance.declarations', 'finance.read', 'convoy.manage']);
create temp table k(c uuid, v uuid, p text, d uuid, g uuid); grant all on k to authenticated;

select tests.login((select admin from u));
insert into k(c, v, p) select public.company_create('Garage Ouest', 'Garage', '500000000000000071', 'Jean OUEST', 'aucune', null, 't'),
  public.company_create('Fourgons Sûrs', 'Convoyage de fonds', '500000000000000072', 'Marc FORT', 'aucune', null, 't'), private.period_of(now());
select public.convoy_designate((select v from k), true, 'Contrat de convoyage');
select tests.logout();

-- Seul le dirigeant du convoyeur ajoute des collecteurs
select tests.login((select boss from u));
select tests.throws($$select public.convoy_agent_add((select v from k), '500000000000000073', 'Paul COLLECTE')$$, 'autre dirigeant : refusé', '42501');
select tests.throws($$select public.convoy_agent_add((select c from k), '500000000000000073', 'Paul COLLECTE')$$, 'entreprise non convoyeur : refusé', '42501');
select tests.logout();
select tests.login((select lead from u));
update k set g = public.convoy_agent_add((select v from k), '500000000000000073', 'Paul COLLECTE');
select tests.throws($$select public.convoy_agent_add((select v from k), '500000000000000073', 'Paul COLLECTE')$$, 'pas de doublon', '23505');
select tests.throws($$select public.convoy_agent_add((select v from k), 'abc', 'X Y')$$, 'identifiant Discord vérifié', '22023');
select tests.ok((select count(*) from public.convoy_agents where convoy_id = (select v from k)) = 1, 'le dirigeant voit ses collecteurs');
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select col from u) and link = '/convoyage/' || (select v from k)) = 1, 'collecteur prévenu');

-- Bulletin émis → collecte : le collecteur est notifié et la voit
select tests.login((select boss from u));
update k set d = public.declaration_submit((select c from k), private.period_add((select p from k), -2), 500000, 50000, '[]', 'Jean OUEST', null, false, null, null);
select tests.logout();
select tests.login((select admin from u));
select public.declaration_review((select d from k), true);
select tests.logout();
select tests.ok((select count(*) from public.notifications where user_id = (select col from u) and title like 'Collecte à effectuer%') = 1, 'collecteur notifié des collectes');
select tests.ok((select count(*) from public.notifications where user_id = (select col from u) and link like '/entreprise/%') = 0, 'aucune notification de gestion de l''entreprise');

select tests.login((select col from u));
select tests.ok((select count(*) from public.my_convoys() where company_id = (select v from k)) = 1, 'mes collectes : le convoyeur');
select tests.ok((select count(*) from public.my_companies()) = 0, 'aucun accès entreprise');
select tests.ok((select count(*) from public.convoy_orders_list((select v from k))) = 1, 'le collecteur voit les collectes');
select tests.ok((select count(*) from public.companies where id = (select v from k)) = 0, 'pas de lecture de la fiche entreprise');
select tests.ok((select count(*) from public.tax_declarations where company_id = (select v from k)) = 0, 'pas de lecture des déclarations');
select tests.ok(not private.has_company_access((select v from k)), 'pas d''accès à la gestion de l''entreprise');
select tests.throws($$select public.convoy_agent_add((select v from k), '500000000000000074', 'Autre PERSONNE')$$, 'un collecteur n''ajoute personne', '42501');
select tests.ok((select count(*) from public.convoy_agents) = 0, 'un collecteur ne voit pas la liste des collecteurs');
select tests.logout();
update public.profiles set status = 'approved' where id = (select col from u);
select tests.ok(not private.is_prefecture_staff((select col from u)), 'collecteur approuvé : pas personnel Préfecture');

-- Retrait
select tests.login((select lead from u));
select public.convoy_agent_remove((select g from k), 'Fin de mission');
select tests.logout();
select tests.login((select col from u));
select tests.throws($$select public.convoy_orders_list((select v from k))$$, 'retiré : plus d''accès aux collectes', '42501');
select tests.ok((select count(*) from public.my_convoys()) = 0, 'retiré : plus de convoyeur');
select tests.logout();
select tests.ok((select count(*) from public.audit_log where action in ('convoy_agent_add', 'convoy_agent_remove')) = 2, 'ajout et retrait journalisés');
