// Edge Function : réponse de l'assistant automatique de la bulle d'aide.
// Appelée par le site (jeton de la personne connectée) avec { conversation }.
// Vérifie que la conversation appartient à la personne et attend une réponse,
// puis répond avec Gemini (secret GEMINI_API_KEY, si l'assistant IA est activé)
// ou, à défaut, avec les réponses automatiques.
// Gemini peut consulter les données du site via l'outil « consulter » : les
// requêtes passent par la base AVEC LE JETON DE LA PERSONNE (mêmes droits que sur
// le site), en lecture seule, et les identifiants réels sont retirés (redactRows).
// Gemini peut aussi PROPOSER une action (outil « proposer_action ») : elle est
// enregistrée avec le message, la personne la confirme dans la bulle et le site
// l'exécute avec ses propres droits. Rien n'est modifié ici.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.46.1';
import { ACTION_TOOL, actionRefs, buildAction, faqReply, NO_ANSWER, redactRows, systemPrompt, TABLES, type ChatAction, type ChatTurn, type Faq, type Me } from '../_shared/chatbot.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

interface Context { ok: boolean; reason?: string; config: { ai_enabled: boolean }; faq: Faq[]; messages: ChatTurn[] }
interface Part { text?: string; functionCall?: { name: string; args?: Record<string, unknown> }; [k: string]: unknown }
interface Content { role: 'user' | 'model'; parts: Part[] }
interface Filter { colonne?: string; operateur?: string; valeur?: string }

const TOOL = {
  functionDeclarations: [{
    name: 'consulter',
    description: 'Lit une table du site avec les droits de l’utilisateur (lecture seule). Tables : '
      + Object.entries(TABLES).map(([t, d]) => `${t} = ${d}`).join(' ; ')
      + '. Les liens entre tables se font par les colonnes *_id (ex. company_leaders.company_id = companies.id). Sans « colonnes », toutes les colonnes visibles sont renvoyées.',
    parameters: {
      type: 'OBJECT',
      properties: {
        table: { type: 'STRING', enum: Object.keys(TABLES) },
        filtres: { type: 'ARRAY', items: { type: 'OBJECT', properties: {
          colonne: { type: 'STRING' },
          operateur: { type: 'STRING', enum: ['egal', 'contient', 'superieur', 'inferieur', 'vide', 'non_vide'] },
          valeur: { type: 'STRING' },
        }, required: ['colonne', 'operateur'] } },
        colonnes: { type: 'STRING', description: 'colonnes séparées par des virgules (facultatif)' },
        ordre: { type: 'STRING', description: 'colonne de tri (facultatif)' },
        descendant: { type: 'BOOLEAN' },
        limite: { type: 'INTEGER', description: '1 à 50, 20 par défaut' },
      },
      required: ['table'],
    },
  }, ACTION_TOOL],
};

const COL = /^[a-z_][a-z0-9_]*$/;

async function consult(user: SupabaseClient, args: Record<string, unknown>): Promise<unknown> {
  const table = String(args.table ?? '');
  if (!(table in TABLES)) return { erreur: 'Table inconnue' };
  const cols = String(args.colonnes ?? '').split(',').map((c) => c.trim()).filter(Boolean);
  if (cols.some((c) => !COL.test(c))) return { erreur: 'Colonne invalide' };
  let q = user.from(table).select(cols.length ? cols.join(',') : '*');
  for (const f of (Array.isArray(args.filtres) ? args.filtres : []) as Filter[]) {
    const c = String(f.colonne ?? ''), v = String(f.valeur ?? '');
    if (!COL.test(c)) return { erreur: `Colonne invalide : ${c}` };
    if (f.operateur === 'egal') q = q.eq(c, v);
    else if (f.operateur === 'contient') q = q.ilike(c, `%${v.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
    else if (f.operateur === 'superieur') q = q.gte(c, v);
    else if (f.operateur === 'inferieur') q = q.lte(c, v);
    else if (f.operateur === 'vide') q = q.is(c, null);
    else if (f.operateur === 'non_vide') q = q.not(c, 'is', null);
  }
  const order = String(args.ordre ?? '');
  if (order && COL.test(order)) q = q.order(order, { ascending: !args.descendant, nullsFirst: false });
  const limit = Math.min(Math.max(Number(args.limite) || 20, 1), 50);
  const { data, error } = await q.limit(limit);
  if (error) return { erreur: error.message };
  const r = redactRows((data ?? []) as unknown as Record<string, unknown>[]);
  return { nombre: r.rows.length, lignes: r.rows, ...(r.tronque ? { remarque: 'résultat tronqué : affinez les filtres ou les colonnes' } : {}) };
}

/** Vérifie la proposition (noms lus en base avec les droits de la personne) et construit l'action à confirmer. */
async function propose(user: SupabaseClient, args: Record<string, unknown>, me: Me | undefined): Promise<ChatAction | { erreur: string }> {
  const refs = actionRefs(args);
  const [svc, person] = await Promise.all([
    refs.service ? user.rpc('contact_services').then(({ data }) => ((data ?? []) as { id: string; name: string }[]).find((x) => x.id === refs.service)?.name ?? null) : Promise.resolve(null),
    refs.personne ? user.from('profiles').select('rp_name, discord_username').eq('id', refs.personne).maybeSingle()
      .then(({ data }) => (data ? (data as { rp_name: string | null }).rp_name ?? 'ce compte' : null)) : Promise.resolve(null),
  ]);
  return buildAction(args, { service: svc, personne: person, me });
}

async function gemini(key: string, ctx: Context, user: SupabaseClient, me: Me | undefined): Promise<{ text: string | null; error: string | null; calls: number; action?: ChatAction }> {
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
  // Gemini 2.5 : réflexion coupée (sinon elle consomme la limite). Modèles récents : réglage par défaut, limite large.
  const generationConfig = model.startsWith('gemini-2.5')
    ? { temperature: 0.2, maxOutputTokens: 1500, thinkingConfig: { thinkingBudget: 0 } }
    : { temperature: 0.2, maxOutputTokens: 4096 };
  const contents: Content[] = ctx.messages.map((m) => ({ role: m.sender === 'user' ? 'user' : 'model', parts: [{ text: m.body.slice(0, 2000) }] }));
  let calls = 0;
  for (let round = 0; round < 6; round++) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(ctx.faq, me) }] },
        contents,
        tools: [TOOL],
        generationConfig,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const msg = (() => { try { return (JSON.parse(detail) as { error?: { message?: string } }).error?.message; } catch { return null; } })();
      return { text: null, error: `HTTP ${res.status}${msg ? ` : ${msg}` : ''}`.slice(0, 300), calls };
    }
    const data = await res.json() as { candidates?: { finishReason?: string; content?: { parts?: Part[] } }[]; promptFeedback?: { blockReason?: string } };
    const c = data.candidates?.[0];
    const parts = c?.content?.parts ?? [];
    const fnCalls = parts.filter((p) => p.functionCall);
    if (fnCalls.length === 0) {
      const text = parts.map((p) => p.text ?? '').join('').trim();
      return text ? { text, error: null, calls } : { text: null, error: `Réponse vide (${data.promptFeedback?.blockReason ?? c?.finishReason ?? 'inconnue'})`, calls };
    }
    contents.push({ role: 'model', parts });
    const responses: Part[] = [];
    for (const p of fnCalls.slice(0, 4)) {
      calls++;
      const args = p.functionCall!.args ?? {};
      if (p.functionCall!.name === 'proposer_action') {
        const action = await propose(user, args, me).catch((e) => ({ erreur: String(e).slice(0, 200) }));
        if (!('erreur' in action)) {
          const expl = String(args.explication ?? '').trim().slice(0, 1500) || 'Je vous propose l’action suivante.';
          return { text: `${expl}\n\nVérifiez les informations puis confirmez : rien n’est fait sans votre accord.`, error: null, calls, action };
        }
        responses.push({ functionResponse: { name: 'proposer_action', response: { resultat: action } } });
        continue;
      }
      const result = p.functionCall!.name === 'consulter'
        ? await consult(user, args).catch((e) => ({ erreur: String(e).slice(0, 200) }))
        : { erreur: 'Outil inconnu' };
      responses.push({ functionResponse: { name: p.functionCall!.name, response: { resultat: result } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { text: null, error: 'Trop de consultations pour une seule question', calls };
}

async function whoAmI(user: SupabaseClient, uid: string): Promise<Me> {
  const { data: p } = await user.from('profiles').select('rp_name, grade_id, service_id').eq('id', uid).maybeSingle();
  const { data: a } = await user.from('agents').select('id').eq('profile_id', uid).maybeSingle();
  const [{ data: g }, { data: s }] = await Promise.all([
    p?.grade_id ? user.from('grades').select('name').eq('id', p.grade_id).maybeSingle() : Promise.resolve({ data: null }),
    p?.service_id ? user.from('services').select('name').eq('id', p.service_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return { name: p?.rp_name ?? null, profile_id: uid, agent_id: a?.id ?? null, grade: (g as { name?: string } | null)?.name ?? null, service: (s as { name?: string } | null)?.name ?? null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who, error: authErr } = token ? await db.auth.getUser(token) : { data: { user: null }, error: null };
  if (authErr || !who.user) return json({ error: 'Non autorisé' }, 401);
  const body = await req.json().catch(() => ({})) as { conversation?: string };
  if (!body.conversation || !/^[0-9a-f-]{36}$/i.test(body.conversation)) return json({ error: 'Conversation manquante' }, 400);

  const { data, error } = await db.rpc('chat_bot_context', { p_conv: body.conversation, p_user: who.user.id });
  if (error) return json({ error: error.message }, 500);
  const ctx = data as Context;
  if (!ctx.ok) return json({ skipped: ctx.reason });

  const question = [...ctx.messages].reverse().find((m) => m.sender === 'user')?.body ?? '';
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  let answer: string | null = null, source = 'faq', aiError: string | null = null, action: ChatAction | null = null;
  if (ctx.config.ai_enabled && !key) aiError = 'Clé GEMINI_API_KEY absente';
  else if (ctx.config.ai_enabled) {
    // Client « au nom de la personne » : la base applique ses droits (RLS) à chaque lecture.
    const user = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const me = await whoAmI(user, who.user.id).catch(() => undefined);
    const r = await gemini(key, ctx, user, me).catch((e) => ({ text: null, error: String(e).slice(0, 300), calls: 0 }));
    answer = r.text; aiError = r.error; action = r.action ?? null;
    if (answer) source = 'ia';
  }
  if (aiError) console.error('Gemini', aiError);
  answer ??= faqReply(question, ctx.faq);
  const { error: postErr } = await db.rpc('chat_bot_post', { p_conv: body.conversation, p_body: answer || NO_ANSWER, p_source: source, p_error: aiError, p_action: action });
  if (postErr) return json({ error: postErr.message }, 500);
  return json({ source, aiError });
});
