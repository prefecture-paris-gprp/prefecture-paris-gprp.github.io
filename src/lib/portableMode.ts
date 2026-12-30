/** Version portable (téléphone en jeu) : servie sous /portable, avec sa propre session. */
export const PORTABLE_BASE = '/portable';
export const PORTABLE_STORAGE_KEY = 'prefecture-portable-auth';

export function isPortable(pathname = typeof window === 'undefined' ? '' : window.location.pathname): boolean {
  return pathname === PORTABLE_BASE || pathname.startsWith(`${PORTABLE_BASE}/`);
}
