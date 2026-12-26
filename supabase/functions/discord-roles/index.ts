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

  const uid = who.user.id;
  const log = async (outcome: string, detail?: string) => { await db.rpc('discord_roles_log_add', { p_user: uid, p_outcome: outcome, p_detail: detail ?? null }); };

  let body: { provider_token?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Requête invalide' }, 400); }
  const discordToken = typeof body.provider_token === 'string' ? body.provider_token : '';
  if (!/^[A-Za-z0-9._-]{10,200}$/.test(discordToken)) { await log('Jeton Discord absent ou invalide', `longueur ${discordToken.length}`); return json({ error: 'Jeton Discord manquant' }, 400); }

  const { data: guilds } = await db.rpc('discord_roles_guilds');
  if (!Array.isArray(guilds) || guilds.length === 0) { await log('Aucun serveur Discord configuré'); return json({ ok: true, skipped: 'Serveur Discord non configuré' }); }

  const { data: profile } = await db.from('profiles').select('discord_id').eq('id', who.user.id).maybeSingle();
  if (!profile?.discord_id) { await log('Profil sans identifiant Discord'); return json({ error: 'Profil sans identifiant Discord' }, 400); }

  const headers = { Authorization: `Bearer ${discordToken}` };
  const me = await fetch('https://discord.com/api/v10/users/@me', { headers });
  if (!me.ok) { await log('Jeton Discord refusé par Discord', `users/@me : HTTP ${me.status}`); return json({ error: 'Jeton Discord refusé' }, 400); }
  const meData = await me.json() as { id?: string };
  if (meData.id !== profile.discord_id) { await log('Compte Discord différent du profil'); return json({ error: 'Compte Discord différent du profil' }, 403); }

  // Rôles sur chaque serveur configuré (les identifiants de rôles Discord sont uniques).
  const roles: string[] = [];
  const trace: string[] = [];
  for (const guild of guilds as string[]) {
    const res = await fetch(`https://discord.com/api/v10/users/@me/guilds/${guild}/member`, { headers });
    trace.push(`serveur ${guild} : HTTP ${res.status}`);
    if (res.ok) {
      const r = ((await res.json()) as { roles?: string[] }).roles ?? [];
      trace[trace.length - 1] += `, ${r.length} rôle(s)`;
      roles.push(...r);
    } else if (res.status === 403 || res.status === 401) {
      // Connexion faite sans le droit « guilds.members.read » : rien à mettre à jour.
      await log('Droit Discord « guilds.members.read » manquant', trace.join(' ; ') + ' — ' + (await res.text()).slice(0, 300));
      return json({ ok: true, skipped: 'Droit Discord manquant : reconnectez-vous' });
    } else if (res.status !== 404) {
      await log('Discord indisponible', trace.join(' ; ') + ' — ' + (await res.text()).slice(0, 300));
      return json({ error: `Discord indisponible (${res.status})` }, 502);
    }
  }
  // 404 : la personne n'est pas sur ce serveur → aucun rôle de ce serveur.
  const { data: n, error } = await db.rpc('discord_roles_store', { p_user: who.user.id, p_discord: profile.discord_id, p_roles: roles });
  if (error) { await log('Enregistrement impossible', error.message); return json({ error: error.message }, 400); }
  await log(`Rôles enregistrés : ${n}`, trace.join(' ; '));
  return json({ ok: true, roles: n });
});
