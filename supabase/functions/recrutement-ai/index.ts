// Edge Function : rédaction d'une fiche de poste (recrutement) avec Gemini
// (secret GEMINI_API_KEY). Appelée par le site avec le jeton de la personne :
// { titre, service?, consignes?, actuel? }. La base vérifie le droit
// « rh.recruit », journalise la demande (limite horaire) et fournit
// l'organisation ; la réponse est le texte de la description, que le site place
// dans le formulaire. Rien n'est enregistré ici.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { ficheText, normalizeFiche, RESPONSE_SCHEMA, systemPrompt, userPrompt, type RecrutContext, type RecrutRequest } from '../_shared/recrutementAi.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max).trim() : '');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non autorisé' }, 401);
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (!key) return json({ error: 'Rédaction IA indisponible : clé Gemini non configurée' }, 503);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const input: RecrutRequest = { titre: clip(body.titre, 120), consignes: clip(body.consignes, 2000), actuel: clip(body.actuel, 4000) };
  if (!input.titre) return json({ error: 'Indiquez l’intitulé du poste' }, 400);
  const service = typeof body.service === 'string' && UUID.test(body.service) ? body.service : null;

  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: ctx, error } = await user.rpc('recrutement_ai_begin', { p_service: service });
  if (error) return json({ error: error.message }, error.code === '42501' ? 403 : error.code === '54000' ? 429 : 400);

  const model = Deno.env.get('GEMINI_RECRUTEMENT_MODEL') || Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
  const generationConfig: Record<string, unknown> = {
    temperature: 0.6, maxOutputTokens: 4000, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA,
    ...(model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(ctx as RecrutContext) }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt(input) }] }],
        generationConfig,
      }),
    });
    if (!res.ok) {
      const detail = await res.text();
      const msg = (() => { try { return (JSON.parse(detail) as { error?: { message?: string } }).error?.message; } catch { return null; } })();
      console.error('Gemini', res.status, msg);
      return json({ error: `Gemini indisponible (HTTP ${res.status})${msg ? ` : ${msg.slice(0, 200)}` : ''}` }, 502);
    }
    const data = await res.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string } };
    const c = data.candidates?.[0];
    const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let raw: unknown;
    try { raw = JSON.parse(text); } catch {
      return json({ error: `Réponse de l'IA illisible (${data.promptFeedback?.blockReason ?? c?.finishReason ?? 'vide'}). Réessayez.` }, 502);
    }
    const fiche = normalizeFiche(raw);
    if (!fiche.missions.length) return json({ error: 'L’IA n’a produit aucune mission. Précisez les consignes et réessayez.' }, 502);
    return json({ description: ficheText(fiche), model });
  } catch (e) {
    console.error('recrutement-ai', e);
    return json({ error: `Rédaction interrompue : ${String(e).slice(0, 200)}` }, 504);
  }
});
