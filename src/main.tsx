import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { App } from './App';
import { registerServiceWorker } from '@/lib/push';
import { popupNonce } from '@/lib/framed';
import { AuthPopup } from '@/auth/AuthPopup';
import { isPortable } from '@/lib/portableMode';

const nonce = popupNonce();
if (nonce) {
  // Fenêtre de connexion ouverte depuis le site affiché dans une iframe : rend le code et se ferme.
  createRoot(document.getElementById('root')!).render(<StrictMode><AuthPopup nonce={nonce} /></StrictMode>);
} else if (isPortable()) {
  // Version portable (téléphone en jeu) : chargée à part.
  void import('@/portable/PortableApp').then(({ PortableApp }) => {
    createRoot(document.getElementById('root')!).render(<StrictMode><PortableApp /></StrictMode>);
  });
} else {
  registerServiceWorker();
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
}

// Chargement réussi : on oublie la tentative de rechargement et on nettoie l'adresse.
window.setTimeout(() => {
  try { sessionStorage.removeItem('asset-retry'); } catch { /* stockage indisponible */ }
  const u = new URL(window.location.href);
  if (u.searchParams.has('v')) { u.searchParams.delete('v'); window.history.replaceState(window.history.state, '', u.toString()); }
}, 3000);
