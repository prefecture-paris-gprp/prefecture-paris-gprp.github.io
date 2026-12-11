// Edge Function : rédaction d'un arrêté avec Gemini (secret GEMINI_API_KEY).
// Appelée par le site avec le jeton de la personne : { theme, demande, brouillon? }.
// La base vérifie le droit « citizens.publish », journalise la demande (limite
// horaire) et fournit le contexte de rédaction ; la réponse est un brouillon
// structuré (visas, titres, articles) que le site place dans l'éditeur.
// Rien n'est enregistré ni publié ici.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { normalizeDraft, RESPONSE_SCHEMA, systemPrompt, userPrompt, type AiContext, type AiRequest } from '../_shared/arreteAi.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non autorisé' }, 401);
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (!key) return json({ error: 'Rédaction IA indisponible : clé Gemini non configurée' }, 503);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const b = (body.brouillon && typeof body.brouillon === 'object' ? body.brouillon : null) as Record<string, unknown> | null;
  const input: AiRequest = {
    theme: clip(body.theme, 300).trim(), demande: clip(body.demande, 4000).trim(),
    brouillon: b ? { portant: clip(b.portant, 300), visas: clip(b.visas, 12000), dispositif: clip(b.dispositif, 30000) } : null,
  };
  if (!input.theme && !input.demande) return json({ error: 'Indiquez au moins le thème ou ce que vous voulez' }, 400);

  // Client « au nom de la personne » : droits et limite vérifiés par la base.
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: ctx, error } = await user.rpc('arrete_ai_begin');
  if (error) return json({ error: error.message }, error.code === '42501' ? 403 : error.code === '54000' ? 429 : 400);

  const model = Deno.env.get('GEMINI_ARRETE_MODEL') || Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
  const generationConfig: Record<string, unknown> = {
    temperature: 0.4, maxOutputTokens: 12000, responseMimeType: 'application/json', responseSchema: RESPONSE_SCHEMA,
    ...(model.startsWith('gemini-2.5') ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(110000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt(ctx as AiContext) }] },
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
    const draft = normalizeDraft(raw);
    if (!draft.sections.length) return json({ error: 'L’IA n’a produit aucun article. Précisez la demande et réessayez.' }, 502);
    return json({ draft, model });
  } catch (e) {
    console.error('arrete-ai', e);
    return json({ error: `Rédaction interrompue : ${String(e).slice(0, 200)}` }, 504);
  }
});
