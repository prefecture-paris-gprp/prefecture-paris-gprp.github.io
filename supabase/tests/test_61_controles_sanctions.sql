-- Clôture d'un contrôle : conforme sans montant, redressement chiffré, sanctions au choix.
create temp table u as select tests.create_user('Contrôleur sanctions', '100000000000000611') as dir;
grant select on u to authenticated;
select tests.approve((select dir from u), array['finance.controls']);
insert into public.companies(code, name, activity) values ('ENT-CTRL61A', 'Garage Conforme', 'Garage'), ('ENT-CTRL61B', 'Garage Sanctionné', 'Garage');
create temp table k(ct uuid, ct2 uuid, co uuid, co2 uuid);
insert into k(co, co2) select (select id from public.companies where code = 'ENT-CTRL61A'), (select id from public.companies where code = 'ENT-CTRL61B');
grant all on k to authenticated;

select tests.login((select dir from u));
update k set ct = public.tax_control_open((select co from k), 'ciblage', 'Vérif', null, false);
update k set ct2 = public.tax_control_open((select co2 from k), 'ciblage', 'Vérif', null, false);
-- Conforme : un montant éventuel est ignoré.
select public.tax_control_close((select ct from k), 'conforme', 'RAS', 5000);
select tests.ok((select adjustment is null and penalty_id is null and sanctions = '[]'::jsonb from public.tax_controls where id = (select ct from k)), 'conforme : aucun montant');
select tests.ok((select count(*) = 0 from public.company_penalties where company_id = (select co from k)), 'conforme : aucune pénalité');

select tests.throws($$select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', null, '[]')$$, 'sanction : au moins une', '22023');
select tests.throws($$select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', null, '[{"kind":"amende"}]')$$, 'amende sans montant', '22023');
select tests.throws($$select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', null, '[{"kind":"autre"}]')$$, 'autre sans précision', '22023');
select tests.throws($$select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', null, '[{"kind":"blame"}]')$$, 'sanction inconnue', '22023');
select tests.throws($$select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', null, '[{"kind":"avertissement"},{"kind":"avertissement"}]')$$, 'sanction en double', '22023');
select public.tax_control_close((select ct2 from k), 'sanction', 'Fraude', 10000,
  jsonb_build_array(jsonb_build_object('kind', 'amende', 'amount', 15000), jsonb_build_object('kind', 'avertissement'),
    jsonb_build_object('kind', 'fermeture', 'ends_at', now() + interval '3 days'), jsonb_build_object('kind', 'autre', 'label', 'Retrait de licence')));
select tests.logout();

select tests.ok((select jsonb_array_length(sanctions) = 4 and adjustment = 10000 from public.tax_controls where id = (select ct2 from k)), 'sanctions enregistrées avec le redressement');
select tests.ok((select count(*) = 4 from public.company_sanctions where company_id = (select co2 from k) and status = 'active'), 'chaque sanction est inscrite dans les sanctions de l''entreprise');
select tests.ok((select count(*) = 1 from public.company_sanctions where company_id = (select co2 from k) and kind = 'fermeture' and ends_at > now() and starts_at is not null), 'fermeture avec date de fin');
select tests.ok((select count(*) = 2 and sum(amount) = 25000 from public.company_penalties where company_id = (select co2 from k) and kind in ('amende', 'redressement') and status = 'due'),
  'amende et redressement à payer');
select tests.ok((select count(*) = 1 from public.company_notices where kind = 'fermeture' and company_id = (select co2 from k) and message like '%contrôle fiscal%'), 'fermeture annoncée sur Discord (arrêté en image)');
select tests.ok((select jsonb_array_length(data -> 'sanctions') = 4 and message like '%amende de%fermeture administrative%retrait de licence%'
  from public.company_notices where company_id = (select co2 from k) and data ->> 'stage' = 'cloture'), 'conclusion en image avec les sanctions');
