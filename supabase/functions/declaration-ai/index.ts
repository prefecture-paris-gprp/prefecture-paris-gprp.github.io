// Edge Function : analyse des déclarations par Gemini (secret GEMINI_API_KEY),
// en complément des contrôles automatiques.
// - Appel planifié : Authorization: Bearer <CRON_SECRET> → traite la file (5 au plus).
// - Appel depuis le site { declaration } avec le jeton d'un agent : la base
//   vérifie le droit « finance.declarations » et la limite horaire, puis
//   l'analyse est faite tout de suite.
// Le résultat (résumé, risque, anomalies) est enregistré par declaration_ai_result.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { safeEqual } from '../_shared/discord.ts';
import { ANALYSE_SCHEMA, normalizeAnalyse, SYSTEM_PROMPT, userPrompt } from '../_shared/declarationAi.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function gemini(key: string, model: string, context: unknown): Promise<{ raw: unknown } | { error: string }> {
  const generationConfig: Record<string, unknown> = {
    temperature: 0.2, maxOutputTokens: 3000, responseMimeType: 'application/json', responseSchema: ANALYSE_SCHEMA,
    ...(model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] }, contents: [{ role: 'user', parts: [{ text: userPrompt(context) }] }], generationConfig }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const msg = (() => { try { return (JSON.parse(detail) as { error?: { message?: string } }).error?.message; } catch { return null; } })();
      return { error: `Gemini indisponible (HTTP ${res.status})${msg ? ` : ${msg.slice(0, 200)}` : ''}` };
    }
    const data = await res.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string } };
    const c = data.candidates?.[0];
    const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    try { return { raw: JSON.parse(text) }; } catch { return { error: `Réponse de l'IA illisible (${data.promptFeedback?.blockReason ?? c?.finishReason ?? 'vide'})` }; }
  } catch (e) {
    return { error: `Analyse interrompue : ${String(e).slice(0, 200)}` };
  }
}

async function processItems(db: ReturnType<typeof createClient>, key: string, model: string, items: { id: string; context: unknown }[]) {
  let done = 0, failed = 0, anomalies = 0;
  for (const it of items) {
    const r = await gemini(key, model, it.context);
    if ('error' in r) {
      console.error('declaration-ai', it.id, r.error);
      await db.rpc('declaration_ai_result', { p_id: it.id, p_result: null, p_model: model, p_error: r.error });
      failed++;
      continue;
    }
    const res = await db.rpc('declaration_ai_result', { p_id: it.id, p_result: normalizeAnalyse(r.raw), p_model: model, p_error: null });
    if (res.error) { console.error('declaration-ai', it.id, res.error.message); failed++; continue; }
    anomalies += Number(res.data ?? 0);
    done++;
  }
  return { done, failed, anomalies };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const auth = req.headers.get('authorization') ?? '';
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  const model = Deno.env.get('GEMINI_DECLARATION_MODEL') || Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const secret = Deno.env.get('CRON_SECRET') ?? '';

  // Appel planifié : traitement de la file.
  if (secret && safeEqual(auth, `Bearer ${secret}`)) {
    if (!key) return json({ skipped: 'clé Gemini non configurée' });
    const { data, error } = await db.rpc('declaration_ai_claim', { p_limit: 5, p_id: null });
    if (error) return json({ error: error.message }, 500);
    return json(await processItems(db, key, model, (data ?? []) as { id: string; context: unknown }[]));
  }

  // Demande d'un agent depuis le site.
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non autorisé' }, 401);
  if (!key) return json({ error: 'Analyse IA indisponible : clé Gemini non configurée' }, 503);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (typeof body.declaration !== 'string' || !UUID.test(body.declaration)) return json({ error: 'Déclaration invalide' }, 400);
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const reqRes = await user.rpc('declaration_ai_request', { p_decl: body.declaration });
  if (reqRes.error) return json({ error: reqRes.error.message }, reqRes.error.code === '42501' ? 403 : reqRes.error.code === '54000' ? 429 : 400);
  const { data, error } = await db.rpc('declaration_ai_claim', { p_limit: 1, p_id: body.declaration });
  if (error) return json({ error: error.message }, 500);
  const r = await processItems(db, key, model, (data ?? []) as { id: string; context: unknown }[]);
  if (r.failed) return json({ error: 'L’analyse a échoué ; elle sera retentée automatiquement.' }, 502);
  return json({ ...r, model });
});
