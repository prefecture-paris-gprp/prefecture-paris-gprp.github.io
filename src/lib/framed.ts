// Site affiché dans une iframe (autre site, tablette en jeu…) : Discord refuse d'être
// affiché dans une iframe, la connexion passe donc par une fenêtre à part. Le code de
// retour revient à l'iframe (message direct, ou relais serveur si le lien entre les
// fenêtres est coupé), qui l'échange avec son propre vérificateur PKCE.

export function inFrame(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

export const POPUP_PARAM = 'connexion_fenetre';
export const RELAY_MESSAGE = 'prefecture-auth-code';

/** Identifiant de la fenêtre de connexion (dans l'adresse de retour), ou null. */
export function popupNonce(search = window.location.search): string | null {
  const n = new URLSearchParams(search).get(POPUP_PARAM);
  return n && /^[0-9a-f]{32,64}$/.test(n) ? n : null;
}

export function newNonce(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
