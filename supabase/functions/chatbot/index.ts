// Edge Function : réponse de l'assistant automatique de la bulle d'aide.
// Appelée par le site (jeton de la personne connectée) avec { conversation }.
// Vérifie que la conversation appartient à la personne et attend une réponse,
// puis répond avec Gemini (secret GEMINI_API_KEY, si l'assistant IA est activé)
// ou, à défaut, avec les réponses automatiques. Gemini ne reçoit que le plan du
// site, les réponses automatiques et les derniers messages de la conversation.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { faqReply, NO_ANSWER, systemPrompt, type ChatTurn, type Faq } from '../_shared/chatbot.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

interface Context { ok: boolean; reason?: string; config: { ai_enabled: boolean }; faq: Faq[]; messages: ChatTurn[] }

async function gemini(key: string, ctx: Context): Promise<string | null> {
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt(ctx.faq) }] },
      contents: ctx.messages.map((m) => ({ role: m.sender === 'user' ? 'user' : 'model', parts: [{ text: m.body.slice(0, 2000) }] })),
      generationConfig: { temperature: 0.3, maxOutputTokens: 600 },
    }),
  });
  if (!res.ok) { console.error('Gemini', res.status, (await res.text()).slice(0, 300)); return null; }
  const data = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
  return text || null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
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
  let answer: string | null = null, source = 'faq';
  if (ctx.config.ai_enabled && key) {
    answer = await gemini(key, ctx).catch((e) => { console.error('Gemini', String(e)); return null; });
    if (answer) source = 'ia';
  }
  answer ??= faqReply(question, ctx.faq);
  const { error: postErr } = await db.rpc('chat_bot_post', { p_conv: body.conversation, p_body: answer || NO_ANSWER });
  if (postErr) return json({ error: postErr.message }, 500);
  return json({ source });
});
