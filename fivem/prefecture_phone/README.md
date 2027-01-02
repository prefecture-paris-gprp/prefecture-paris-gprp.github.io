# Appli « Préfecture » pour lb-phone

Ajoute une icône « Préfecture » sur le téléphone lb-phone. Elle ouvre la version portable du site
(https://prefecture-paris-gprp.github.io/portable), sans passer par l'appli Browser.

## Installation

1. Copier le dossier `prefecture_phone` dans le dossier `resources` du serveur.
2. Dans `server.cfg`, **après** `ensure lb-phone` :
   ```
   ensure prefecture_phone
   ```
3. Redémarrer le serveur (ou `ensure prefecture_phone` dans la console txAdmin).
4. En jeu : l'appli apparaît sur le téléphone (ou dans l'App Store si `Config.DefaultApp = false`).

## Connexion

Chaque agent crée son identifiant et son mot de passe sur le site (menu du profil → Version portable),
puis se connecte une fois dans l'appli. La session reste ouverte après un redémarrage du serveur ;
sinon il suffit de ressaisir l'identifiant.

## Réglages (`config.lua`)

- `Config.DefaultApp` : installée d'office (`true`) ou à installer depuis l'App Store (`false`).
- `Config.Name`, `Config.Description` : texte affiché dans le téléphone.

## En cas de problème

Regarder la console du serveur (F8 côté client) : un message `[prefecture_phone]` en rouge indique que
lb-phone n'a pas accepté l'appli (version de lb-phone trop ancienne, ou identifiant déjà utilisé).
