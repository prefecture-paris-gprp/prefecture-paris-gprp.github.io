// Edge Function : appairage de la version portable (téléphone en jeu).
// Reçoit { login, password, label } (identifiant et mot de passe créés sur le site principal) ; une session de connexion est alors ouverte pour ce compte,
// rattachée à cet appareil seul (révocable depuis le site principal).
// Aucune donnée de session n'est journalisée.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

function claim(token: string, key: string): string | null {
  try {
    const part = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const v = JSON.parse(atob(part + '='.repeat((4 - (part.length % 4)) % 4)))[key];
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  let body: { label?: unknown; login?: unknown; password?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  const login = typeof body.login === 'string' ? body.login.trim().slice(0, 40) : '';
  const password = typeof body.password === 'string' ? body.password.slice(0, 80) : '';
  const label = typeof body.label === 'string' ? body.label.slice(0, 60) : '';
  if (!login || !password) return json({ error: 'Identifiant et mot de passe obligatoires' }, 400);

  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: who, error: claimErr } = await admin.rpc('portable_login_claim', { p_login: login, p_password: password });
  if (claimErr) return json({ error: claimErr.message }, claimErr.code === '42501' ? 403 : 400);
  const { user_id: userId, email, error: refused } = (who ?? {}) as { user_id?: string; email?: string; error?: string };
  if (refused) return json({ error: refused }, 403);
  if (!userId || !email) return json({ error: 'Compte introuvable' }, 400);

  // Ouverture d'une session pour ce compte (lien de connexion à usage unique, jamais envoyé).
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const hashed = link.data?.properties?.hashed_token;
  if (link.error || !hashed) return json({ error: 'Connexion impossible pour le moment' }, 500);
  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: verified, error: otpErr } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: hashed });
  const session = verified?.session;
  if (otpErr || !session || session.user.id !== userId) return json({ error: 'Connexion impossible pour le moment' }, 500);

  const sessionId = claim(session.access_token, 'session_id');
  if (!sessionId) return json({ error: 'Connexion impossible pour le moment' }, 500);
  const reg = await admin.rpc('portable_device_register_login', { p_user: userId, p_session: sessionId, p_label: label });
  if (reg.error) return json({ error: 'Enregistrement de l’appareil impossible' }, 500);

  return json({ access_token: session.access_token, refresh_token: session.refresh_token });
});
