// Edge Function : rédaction d'un document officiel de tout type avec Gemini
// (secret GEMINI_API_KEY). Appelée par le site avec le jeton de la personne :
// { type, demande, brouillon? }. La base vérifie le droit « docgen.use »,
// journalise la demande (limite horaire) et fournit le contexte ; la réponse
// est un document structuré (gabarit adapté au type) que le site affiche
// dans l'éditeur. Rien n'est enregistré ici.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { normalizeDoc, RESPONSE_SCHEMA, systemPrompt, userPrompt, type DocContent, type DocContext, type DocRequest } from '../_shared/documentAi.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });
const clip = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

function brouillonOf(v: unknown): DocContent | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  return {
    typeDocument: clip(b.typeDocument, 80), intitule: clip(b.intitule, 120), numero: clip(b.numero, 40), objet: clip(b.objet, 300),
    meta: (Array.isArray(b.meta) ? b.meta : []).slice(0, 12).map((m) => ({ label: clip((m as Record<string, unknown>)?.label, 60), value: clip((m as Record<string, unknown>)?.value, 600) })),
    autorite: clip(b.autorite, 120), preambule: clip(b.preambule, 12000), formule: clip(b.formule, 60), sautDePage: b.sautDePage === true,
    corps: clip(b.corps, 30000), faitA: clip(b.faitA, 60), date: clip(b.date, 10), signature: clip(b.signature, 1000), signataire: clip(b.signataire, 120),
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Non autorisé' }, 401);
  const key = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (!key) return json({ error: 'Rédaction IA indisponible : clé Gemini non configurée' }, 503);

  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const input: DocRequest = { type: clip(body.type, 120).trim(), demande: clip(body.demande, 6000).trim(), brouillon: brouillonOf(body.brouillon) };
  if (!input.demande) return json({ error: 'Décrivez le document voulu' }, 400);

  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await user.rpc('document_ai_begin');
  if (error) return json({ error: error.message }, error.code === '42501' ? 403 : error.code === '54000' ? 429 : 400);
  const ctx = data as DocContext;

  const model = Deno.env.get('GEMINI_DOCUMENT_MODEL') || Deno.env.get('GEMINI_MODEL') || 'gemini-3.5-flash-lite';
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
        systemInstruction: { parts: [{ text: systemPrompt(ctx) }] },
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
    const out = await res.json() as { candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[]; promptFeedback?: { blockReason?: string } };
    const c = out.candidates?.[0];
    const text = (c?.content?.parts ?? []).map((p) => p.text ?? '').join('');
    let raw: unknown;
    try { raw = JSON.parse(text); } catch {
      return json({ error: `Réponse de l'IA illisible (${out.promptFeedback?.blockReason ?? c?.finishReason ?? 'vide'}). Réessayez.` }, 502);
    }
    const doc = normalizeDoc(raw, ctx.today, { numero: input.brouillon?.numero ?? '', signataire: ctx.auteur?.nom ?? null });
    if (!doc.corps.trim()) return json({ error: 'L’IA n’a produit aucun contenu. Précisez la demande et réessayez.' }, 502);
    return json({ doc, model });
  } catch (e) {
    console.error('document-ai', e);
    return json({ error: `Rédaction interrompue : ${String(e).slice(0, 200)}` }, 504);
  }
});
