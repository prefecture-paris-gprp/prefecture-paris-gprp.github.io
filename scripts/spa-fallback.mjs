// GitHub Pages ne gère pas la réécriture d'URL : une route profonde
// (/rh/agents/12) rechargée directement renvoie 404.html. On publie donc
// une copie de index.html sous ce nom ; React Router prend ensuite le relais.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
if (!existsSync('dist/index.html')) throw new Error('dist/index.html absent : lancer vite build');
copyFileSync('dist/index.html', 'dist/404.html');
// Version portable : vraie page (statut 200) pour le téléphone en jeu.
mkdirSync('dist/portable', { recursive: true });
copyFileSync('dist/index.html', 'dist/portable/index.html');
writeFileSync('dist/.nojekyll', '');

// Page de secours autonome (aucun fichier externe) gardée par le service worker :
// affichée quand GitHub Pages renvoie sa propre page 404 pendant une publication.
const html = readFileSync('dist/index.html', 'utf8')
  .replace(/<script type="module"[^>]*><\/script>\s*/g, '')
  .replace(/<link rel="(modulepreload|stylesheet)"[^>]*>\s*/g, '')
  .replace('<script>', '<script>window.__MT_404 = true;</script>\n    <script>');
if (/\/assets\//.test(html)) throw new Error('maintenance.html ne doit dépendre d’aucun fichier du build');
writeFileSync('dist/maintenance.html', html);
console.log('404.html, portable/, maintenance.html et .nojekyll générés');
