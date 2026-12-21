# Déploiement

Toutes les étapes ci-dessous sont réalisées par l'administrateur avec ses propres comptes. **Aucun secret ne doit
être commité** : les secrets vont dans Supabase (Edge Functions / Vault), les valeurs publiques dans les variables
GitHub Actions.

| Valeur | Nature | Où la placer |
|---|---|---|
| URL du projet Supabase | publique | variable GitHub `VITE_SUPABASE_URL` |
| Clé `anon` Supabase | publique (protégée par RLS) | variable GitHub `VITE_SUPABASE_ANON_KEY` |
| Clé `service_role` | **secrète** | jamais hors de Supabase (fournie automatiquement aux Edge Functions) |
| Token du bot Discord | **secret** | `supabase secrets set DISCORD_BOT_TOKEN=…` |
| `CRON_SECRET` (chaîne aléatoire) | **secret** | `supabase secrets set` + Vault (étape 7) |
| Client secret OAuth Discord | **secret** | Supabase → Authentication → Providers → Discord |
| Chaîne de connexion PostgreSQL | **secrète** | variable d'environnement locale, le temps de l'import |

## 1. Créer le projet Supabase

1. https://supabase.com → *New project*. Région européenne recommandée.
2. Noter l'URL (`https://<ref>.supabase.co`) et la clé `anon` (Project Settings → API).
3. Vérifier le plan : la sauvegarde quotidienne et sa durée de rétention dépendent du plan (voir SECURITE.md).

## 2. Exécuter les migrations

Avec la CLI Supabase (recommandé) :

```bash
npx supabase login
npx supabase link --project-ref <ref>
npx supabase db push          # applique supabase/migrations/* dans l'ordre
```

À défaut : exécuter chaque fichier de `supabase/migrations/` dans l'ordre, dans l'éditeur SQL.

## 3. Désigner le premier administrateur

Dans l'éditeur SQL, **avant** sa première connexion :

```sql
insert into private.bootstrap_admins(discord_id, note) values ('<identifiant Discord numérique>', 'Direction');
```

À sa première connexion, ce compte est approuvé avec les permissions `admin.users`, `admin.permissions`,
`admin.settings` et `audit.read`. Il attribue ensuite les autres permissions depuis l'application.

## 4. Configurer l'OAuth Discord

1. https://discord.com/developers/applications → *New Application* → *OAuth2*.
2. *Redirects* : ajouter `https://<ref>.supabase.co/auth/v1/callback`.
3. Copier *Client ID* et *Client Secret* dans Supabase → Authentication → Sign In / Providers → **Discord**.
4. Supabase → Authentication → URL Configuration :
   - *Site URL* : `https://<organisation>.github.io/`
   - *Redirect URLs* : `https://<organisation>.github.io/**` (et `http://localhost:5173/**` pour le développement).

Le scope demandé est `identify` : l'identifiant Discord stable est enregistré, jamais déduit du pseudonyme.

## 5. Notifications Discord

**Le plus simple : un webhook par événement.** Dans Discord, *Paramètres du salon → Intégrations → Webhooks →
Nouveau webhook → Copier l'URL*, puis dans le site *Administration → Notifications Discord* (permission
`discord.manage`) : pour chaque événement (rappel d'échéance, nouveau message, rendez-vous, visiteur arrivé,
contrat à signer, bulletin de paie…), activer, coller l'URL du webhook, adapter le message (`{mention}`,
`{lien}` et les variables listées) et choisir la mention (aucune, personne concernée, rôle). L'URL n'est jamais
réaffichée ; `@everyone` / `@here` sont toujours bloqués. Renseigner aussi *Adresse du site* pour les liens.

Le bot n'est nécessaire que pour les événements **sans** webhook (envoi dans un salon unique) :

### 5 bis. Bot Discord (facultatif)

1. Dans la même application Discord : *Bot* → *Reset Token* → copier le token (secret).
2. Inviter le bot sur le serveur avec la permission *Send Messages* sur le salon choisi
   (OAuth2 → URL Generator → scope `bot`).
3. Activer le mode développeur Discord, copier l'identifiant du serveur et du salon.
4. Dans l'application (permission `admin.settings`), ou dans l'éditeur SQL :
   ```sql
   select public.admin_set_setting('discord',
     '{"guild_id":"<serveur>","channel_id":"<salon>","enabled":true,"site_url":"https://<organisation>.github.io"}',
     'Configuration initiale');
   ```
   (tout paramètre contenant un token est refusé par la base).

Le salon doit être privé ou réservé aux dirigeants : les messages ne contiennent **aucun montant**, seulement une
mention ciblée (`<@ID>`, `allowed_mentions` restreint) et un lien vers l'espace authentifié.

## 6. Edge Functions et secrets

```bash
openssl rand -hex 32                                  # → CRON_SECRET
npx supabase secrets set CRON_SECRET=<valeur>          # + DISCORD_BOT_TOKEN=<token> si un bot est utilisé
npx supabase functions deploy discord-dispatch --no-verify-jwt
npx supabase functions deploy generate-assessment-pdf --no-verify-jwt
npx supabase functions deploy generate-hr-pdf --no-verify-jwt
npx supabase functions deploy push-dispatch --no-verify-jwt   # notifications téléphone / ordinateur (clés VAPID créées automatiquement)
```

`--no-verify-jwt` : ces fonctions ne sont pas appelées par les navigateurs ; elles exigent l'en-tête
`Authorization: Bearer <CRON_SECRET>` (comparaison en temps constant).

## 7. Tâches planifiées (Supabase Cron)

Activer les extensions `pg_cron` et `pg_net` (Database → Extensions), puis dans l'éditeur SQL :

```sql
select vault.create_secret('<CRON_SECRET>', 'cron_secret');

select cron.schedule('discord-dispatch', '* * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/discord-dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
select cron.schedule('assessment-pdf', '*/2 * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/generate-assessment-pdf',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
select cron.schedule('hr-pdf', '*/2 * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/generate-hr-pdf',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
select cron.schedule('push-dispatch', '* * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/push-dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
select cron.schedule('budget-docs', '* * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/budget-docs',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')))
$$);
-- Créée automatiquement par la migration 0117 si les tâches ci-dessus existent déjà :
select cron.schedule('declaration-ai', '*/2 * * * *', $$
  select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/declaration-ai',
    headers := jsonb_build_object('Authorization', 'Bearer ' ||
      (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')), timeout_milliseconds := 120000)
$$);
select cron.schedule('fiscal-tick', '*/15 * * * *', $$ select public.fiscal_tick() $$);
select cron.schedule('watchlist-expire', '7 * * * *', $$ select public.watchlist_expire() $$);
```

Une panne Discord ou une erreur PDF ne bloque jamais les traitements : les éléments restent en file et sont
retentés (backoff exponentiel), consultables dans *Administration → File Discord*.

## 8. Importer la sauvegarde

Voir [MIGRATION.md](MIGRATION.md) — d'abord sur une copie du projet.

## 9. GitHub Pages

1. Dépôt → *Settings → Pages* → *Source* : **GitHub Actions**.
2. *Settings → Secrets and variables → Actions → Variables* : créer `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY`.
3. Pousser sur `main` : le workflow exécute lint, TypeScript, tests unitaires, tests SQL, build et tests de bout en
   bout ; le déploiement n'a lieu que si tout réussit.

Le site est servi à la racine (`<organisation>.github.io`). Pour un autre dépôt (sous-chemin), définir
`VITE_BASE=/<depot>/` au build et ajuster les URL de redirection Supabase.

## 10. Vérifier

- Ouvrir directement `https://<organisation>.github.io/admin/comptes` : l'écran de connexion s'affiche (le
  `404.html` généré au build relaie la route à l'application).
- Se connecter avec le compte d'amorçage, approuver un second compte, vérifier qu'il ne voit que ce qui lui est
  attribué.
- *Administration → File Discord* : vérifier l'envoi d'un premier message.
