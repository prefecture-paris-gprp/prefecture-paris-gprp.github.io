// Edge Function : rédaction d'une fiche de poste (recrutement) avec Gemini
// (secret GEMINI_API_KEY). Appelée par le site avec le jeton de la personne :
// { titre, service?, consignes?, actuel? }. La base vérifie le droit
// « rh.recruit », journalise la demande (limite horaire) et fournit
// l'organisation ; la réponse est le texte de la description, que le site place
// dans le formulaire. Rien n'est enregistré ici.
// Mode « candidature » ({ candidature: id }) : analyse d'une candidature (résumé,
// points forts / d'attention, questions d'entretien) pour aider le recruteur.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { ANALYSE_SCHEMA, analyseText, candidaturePrompt, ficheText, normalizeAnalyse, normalizeFiche, RESPONSE_SCHEMA, systemPrompt, userPrompt,
  type CandidatureContext, type RecrutContext, type RecrutRequest } from '../_shared/recrutementAi.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Appel à Gemini avec réponse JSON structurée. */
async function gemini(key: string, model: string, system: string, prompt: string, schema: unknown, temperature: number): Promise<{ raw: unknown } | { error: string; status: number }> {
  const generationConfig: Record<string, unknown> = {
    temperature, maxOutputTokens: 4000, responseMimeType: 'application/json', responseSchema: schema,
    ...(model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const msg = (() => { try { return (JSON.parse(detail) as { error?: { message?: string } }).error?.message; } catch { return null; } })();
      console.error('Gemini', res.status, msg);
      return { error: `Gemini indisponible (HTTP ${res.status})${msg ? ` : ${msg.slice(0, 200)}` : ''}`, status: 502 };
    }
    const data = await res.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string } };
    const c = data.candidates?.[0];
    const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    try { return { raw: JSON.parse(text) }; } catch {
      return { error: `Réponse de l'IA illisible (${data.promptFeedback?.blockReason ?? c?.finishReason ?? 'vide'}). Réessayez.`, status: 502 };
    }
  } catch (e) {
    console.error('recrutement-ai', e);
    return { error: `Rédaction interrompue : ${String(e).slice(0, 200)}`, status: 504 };
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non autorisé' }, 401);
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (!key) return json({ error: 'Rédaction IA indisponible : clé Gemini non configurée' }, 503);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const model = Deno.env.get('GEMINI_RECRUTEMENT_MODEL') || Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';

  // Analyse d'une candidature
  if (typeof body.candidature === 'string') {
    if (!UUID.test(body.candidature)) return json({ error: 'Candidature invalide' }, 400);
    const { data: ctx, error } = await user.rpc('recrutement_ai_candidature', { p_app: body.candidature });
    if (error) return json({ error: error.message }, error.code === '42501' ? 403 : error.code === '54000' ? 429 : 400);
    const p = candidaturePrompt(ctx as CandidatureContext);
    const r = await gemini(key, model, p.system, p.user, ANALYSE_SCHEMA, 0.3);
    if ('error' in r) return json({ error: r.error }, r.status);
    const analyse = normalizeAnalyse(r.raw);
    if (!analyse.resume && !analyse.questions.length) return json({ error: 'L’IA n’a produit aucune analyse. Réessayez.' }, 502);
    return json({ analyse, note: analyseText(analyse), model });
  }

  // Rédaction de la fiche de poste
  const input: RecrutRequest = { titre: clip(body.titre, 120), consignes: clip(body.consignes, 2000), actuel: clip(body.actuel, 4000) };
  if (!input.titre) return json({ error: 'Indiquez l’intitulé du poste' }, 400);
  const service = typeof body.service === 'string' && UUID.test(body.service) ? body.service : null;
  const { data: ctx, error } = await user.rpc('recrutement_ai_begin', { p_service: service });
  if (error) return json({ error: error.message }, error.code === '42501' ? 403 : error.code === '54000' ? 429 : 400);
  const r = await gemini(key, model, systemPrompt(ctx as RecrutContext), userPrompt(input), RESPONSE_SCHEMA, 0.6);
  if ('error' in r) return json({ error: r.error }, r.status);
  const fiche = normalizeFiche(r.raw);
  if (!fiche.missions.length) return json({ error: 'L’IA n’a produit aucune mission. Précisez les consignes et réessayez.' }, 502);
  return json({ description: ficheText(fiche), model });
});
