-- Connexion depuis une iframe : relais du code de retour, repris une seule fois
set role anon;
select public.auth_relay_put('0123456789abcdef0123456789abcdef', 'code-de-retour-1');
select tests.ok(public.auth_relay_take('ffffffffffffffffffffffffffffffff') is null, 'identifiant inconnu : rien');
select tests.ok(public.auth_relay_take('0123456789abcdef0123456789abcdef') = 'code-de-retour-1', 'code repris avec le bon identifiant');
select tests.ok(public.auth_relay_take('0123456789abcdef0123456789abcdef') is null, 'code repris une seule fois');
select tests.throws($$select public.auth_relay_put('pas-un-identifiant', 'code-de-retour-2')$$, 'identifiant invalide refusé', '23514');
select tests.throws($$select count(*) from public.auth_relay$$, 'aucune lecture directe de la table', '42501');
reset role;
update public.auth_relay set created_at = now() - interval '10 minutes';
set role anon;
select public.auth_relay_put('abcdefabcdefabcdefabcdefabcdefab', 'code-de-retour-3');
reset role;
update public.auth_relay set created_at = now() - interval '10 minutes' where nonce = 'abcdefabcdefabcdefabcdefabcdefab';
set role anon;
select tests.ok(public.auth_relay_take('abcdefabcdefabcdefabcdefabcdefab') is null, 'code expiré (5 minutes) : non repris');
reset role;
