// Edge Function : lecture des rôles Discord de la personne connectée, sans bot.
// Appelée par le site juste après la connexion Discord avec { provider_token }
// (jeton Discord de la personne, droit « guilds.members.read »). Lit ses rôles
// sur le serveur configuré (paramètre « discord.roles ») et les enregistre, après
// avoir vérifié que le compte Discord lu est bien celui du profil connecté.
// Le jeton Discord n'est ni stocké ni journalisé.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non connecté' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: who, error: authErr } = await db.auth.getUser(token);
  if (authErr || !who.user) return json({ error: 'Non connecté' }, 401);

  let body: { provider_token?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  const discordToken = typeof body.provider_token === 'string' ? body.provider_token : '';
  if (!/^[A-Za-z0-9._-]{10,200}$/.test(discordToken)) return json({ error: 'Jeton Discord manquant' }, 400);

  const { data: guilds } = await db.rpc('discord_roles_guilds');
  if (!Array.isArray(guilds) || guilds.length === 0) return json({ ok: true, skipped: 'Serveur Discord non configuré' });

  const { data: profile } = await db.from('profiles').select('discord_id').eq('id', who.user.id).maybeSingle();
  if (!profile?.discord_id) return json({ error: 'Profil sans identifiant Discord' }, 400);

  const headers = { Authorization: `Bearer ${discordToken}` };
  const me = await fetch('https://discord.com/api/v10/users/@me', { headers });
  if (!me.ok) return json({ error: 'Jeton Discord refusé' }, 400);
  const meData = await me.json() as { id?: string };
  if (meData.id !== profile.discord_id) return json({ error: 'Compte Discord différent du profil' }, 403);

  // Rôles sur chaque serveur configuré (les identifiants de rôles Discord sont uniques).
  const roles: string[] = [];
  for (const guild of guilds as string[]) {
    const res = await fetch(`https://discord.com/api/v10/users/@me/guilds/${guild}/member`, { headers });
    if (res.ok) roles.push(...(((await res.json()) as { roles?: string[] }).roles ?? []));
    // Connexion faite sans le droit « guilds.members.read » : rien à mettre à jour.
    else if (res.status === 403) return json({ ok: true, skipped: 'Droit Discord manquant : reconnectez-vous' });
    else if (res.status !== 404) return json({ error: `Discord indisponible (${res.status})` }, 502);
  }
  // 404 : la personne n'est pas sur ce serveur → aucun rôle de ce serveur.
  const { data: n, error } = await db.rpc('discord_roles_store', { p_user: who.user.id, p_discord: profile.discord_id, p_roles: roles });
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true, roles: n });
});
