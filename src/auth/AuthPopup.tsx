import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { RELAY_MESSAGE } from '@/lib/framed';

/** Fenêtre de connexion Discord ouverte depuis l'iframe : transmet le code de retour puis se ferme. */
export function AuthPopup({ nonce }: { nonce: string }) {
  const [state, setState] = useState<'envoi' | 'ok' | 'erreur'>('envoi');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (!code) { setError(params.get('error_description') ?? 'Connexion annulée'); setState('erreur'); return; }
    try { window.opener?.postMessage({ type: RELAY_MESSAGE, nonce, code }, window.location.origin); } catch { /* lien entre fenêtres coupé : relais serveur */ }
    void supabase.rpc('auth_relay_put', { p_nonce: nonce, p_code: code }).then(() => {
      setState('ok');
      window.setTimeout(() => window.close(), 800);
    });
  }, [nonce]);
  return (
    <div className="flex min-h-screen items-center justify-center p-6 text-center">
      <div className="max-w-sm space-y-2">
        <p className="text-lg font-semibold">{state === 'erreur' ? 'Connexion non aboutie' : state === 'ok' ? 'Connexion réussie' : 'Connexion en cours…'}</p>
        <p className="text-sm text-muted">{state === 'erreur' ? error : 'Vous pouvez fermer cette fenêtre et revenir sur le site.'}</p>
      </div>
    </div>
  );
}
