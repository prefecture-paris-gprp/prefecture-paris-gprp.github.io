// Edge Function : produit les bulletins du budget (demande, décision, état de
// paye) en PNG, les archive (stockage budget-docs) et déclenche leur envoi
// Discord ; met aussi à jour les prévisions (sans jamais les appliquer).
// - Appel planifié : Authorization: Bearer <CRON_SECRET> (chaque minute).
// - Appel depuis le site par un utilisateur connecté : traitement immédiat.
// - Corps { test: <code> } (permission discord.manage) : image d'exemple jointe au message de test.
// Textes des bulletins : modèles d'Administration → Notifications Discord.
// Polices et moteur de rendu (resvg, WebAssembly) servis par le site : public/fonts, public/vendor.
import { createClient } from 'npm:@supabase/supabase-js@2.46.1';
import { initWasm, Resvg } from 'npm:@resvg/resvg-wasm@2.6.2';
import { safeEqual } from '../_shared/discord.ts';
import { docPath, docSvg, FONT_FILES, type BudgetDocKind, type DocTemplate } from '../_shared/budgetDocs.ts';
import { avisPath, avisSvg, rappelSvg, SAMPLE_AVIS, SAMPLE_DEMEURE, SAMPLE_RAPPEL, SAMPLE_RELANCE, SAMPLE_RETARD, type AvisDoc, type RappelDoc } from '../_shared/avisDoc.ts';
import { controlePath, controleSvg, SAMPLE_CONTROLES, type ControleDoc, type ControleStage } from '../_shared/controleDoc.ts';
import { radiationPath, radiationSvg, SAMPLE_RADIATION, type RadiationDoc } from '../_shared/radiationDoc.ts';
import { fermeturePath, fermetureSvg, SAMPLE_FERMETURE, type FermetureDoc } from '../_shared/fermetureDoc.ts';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

let ready: Promise<Uint8Array[]> | null = null;
function prepare(siteUrl: string): Promise<Uint8Array[]> {
  ready ??= (async () => {
    const wasm = await fetch(`${siteUrl}/vendor/resvg-2.6.2.wasm`);
    if (!wasm.ok) throw new Error(`Moteur de rendu introuvable sur ${siteUrl} (HTTP ${wasm.status})`);
    await initWasm(await wasm.arrayBuffer());
    return Promise.all(FONT_FILES.map(async (f) => {
      const r = await fetch(`${siteUrl}/fonts/${f}`);
      if (!r.ok) throw new Error(`Police ${f} introuvable sur ${siteUrl} (HTTP ${r.status})`);
      return new Uint8Array(await r.arrayBuffer());
    }));
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

function siteOf(cfg: { site_url?: string } | null) {
  return (cfg?.site_url && /^https:\/\//.test(cfg.site_url) ? cfg.site_url : 'https://prefecture-paris-gprp.github.io').replace(/\/$/, '');
}

/** Message de test avec l'image d'exemple : droits vérifiés en base avec la session de l'utilisateur. */
async function sendTest(db: ReturnType<typeof createClient>, token: string, code: string) {
  const user = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const kind = await user.rpc('notification_test_image_kind', { p_code: code });
  if (kind.error) return json({ error: kind.error.message }, 403);
  let path: string | null = null;
  if (kind.data) {
    const fonts = await prepare(siteOf((await db.rpc('discord_config')).data as { site_url?: string } | null));
    const k = String(kind.data);
    const svg = k === 'radiation' ? radiationSvg(SAMPLE_RADIATION) : k === 'fermeture' ? fermetureSvg(SAMPLE_FERMETURE) : k.startsWith('controle:') ? controleSvg(SAMPLE_CONTROLES[k.slice(9) as ControleStage] ?? SAMPLE_CONTROLES.ouverture)
      : k === 'avis' ? avisSvg(SAMPLE_AVIS) : rappelSvg(k === 'retard' ? SAMPLE_RETARD : k === 'relance' ? SAMPLE_RELANCE : k === 'mise_en_demeure' ? SAMPLE_DEMEURE : SAMPLE_RAPPEL);
    const png = new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
    path = `tests/notifications/${code}-${Date.now()}.png`;
    const up = await db.storage.from('company-files').upload(path, png, { contentType: 'image/png', upsert: true });
    if (up.error) return json({ error: up.error.message }, 500);
  }
  const res = await user.rpc('notification_event_test', { p_code: code, p_attachment: path });
  if (res.error) return json({ error: res.error.message }, 400);
  return json({ queued: true, image: !!path });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const auth = req.headers.get('authorization') ?? '';
  const secret = Deno.env.get('CRON_SECRET') ?? '';
  if (!(secret && safeEqual(auth, `Bearer ${secret}`))) {
    const token = auth.replace(/^Bearer\s+/i, '');
    const { data } = token ? await db.auth.getUser(token) : { data: { user: null } };
    if (!data.user) return json({ error: 'Non autorisé' }, 401);
    const body = (await req.json().catch(() => ({}))) as { test?: unknown };
    if (typeof body.test === 'string') return await sendTest(db, token, body.test);
  }
  const tick = await db.rpc('budget_tick');
  const cfg = (await db.rpc('discord_config')).data as { site_url?: string } | null;
  const siteUrl = siteOf(cfg);
  const { data: docs, error } = await db.rpc('budget_documents_pending', { p_limit: 3 });
  const templates = ((await db.rpc('budget_document_templates')).data ?? {}) as Record<BudgetDocKind, Partial<DocTemplate>>;
  if (error) return json({ error: error.message }, 500);
  let generated = 0, failed = 0;
  // Avis d'imposition (tampon « À PAYER » puis « PAYÉ ») : joints au message Discord, affichés dans l'espace entreprise.
  const avis = await db.rpc('assessment_images_pending', { p_limit: 5 });
  if ((avis.data ?? []).length) {
    try {
      const fonts = await prepare(siteUrl);
      for (const a of avis.data as (AvisDoc & { id: string; company_id: string })[]) {
        try {
          const png = new Resvg(avisSvg(a), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
          const path = avisPath(a.company_id, a.ref, a.status);
          const up = await db.storage.from('company-files').upload(path, png, { contentType: 'image/png', upsert: true });
          if (up.error) throw up.error;
          await db.rpc('assessment_image_result', { p_id: a.id, p_path: path, p_error: null });
          generated++;
        } catch (e) {
          await db.rpc('assessment_image_result', { p_id: a.id, p_path: null, p_error: String((e as Error).message ?? e) });
          failed++;
        }
      }
    } catch (e) {
      for (const a of avis.data as { id: string }[]) await db.rpc('assessment_image_result', { p_id: a.id, p_path: null, p_error: (e as Error).message });
    }
  }
  // Rappels de déclaration (2 h avant l'échéance) et avis de retard, joints au message Discord.
  const notices = await db.rpc('company_notices_pending', { p_limit: 10 });
  if ((notices.data ?? []).length) {
    try {
      const fonts = await prepare(siteUrl);
      for (const n of notices.data as { id: string; company_id: string; ref: string; data: RappelDoc }[]) {
        try {
          const png = new Resvg(rappelSvg(n.data), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
          const path = `${n.company_id}/${n.data.kind === 'retard' ? 'retards' : n.data.kind === 'relance' ? 'relances' : n.data.kind === 'mise_en_demeure' ? 'mises-en-demeure' : 'rappels'}/${n.ref}-${n.id.slice(0, 8)}.png`;
          const up = await db.storage.from('company-files').upload(path, png, { contentType: 'image/png', upsert: true });
          if (up.error) throw up.error;
          await db.rpc('company_notice_result', { p_id: n.id, p_path: path, p_error: null });
          generated++;
        } catch (e) {
          await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: String((e as Error).message ?? e) });
          failed++;
        }
      }
    } catch (e) {
      for (const n of notices.data as { id: string }[]) await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: (e as Error).message });
    }
  }
  // Contrôles fiscaux (avis de contrôle, convocation, conclusion), joints au message Discord.
  const controls = await db.rpc('control_notices_pending', { p_limit: 10 });
  if ((controls.data ?? []).length) {
    try {
      const fonts = await prepare(siteUrl);
      for (const n of controls.data as { id: string; company_id: string; data: ControleDoc }[]) {
        try {
          const png = new Resvg(controleSvg(n.data), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
          const path = controlePath(n.company_id, n.data, n.id);
          const up = await db.storage.from('company-files').upload(path, png, { contentType: 'image/png', upsert: true });
          if (up.error) throw up.error;
          await db.rpc('company_notice_result', { p_id: n.id, p_path: path, p_error: null });
          generated++;
        } catch (e) {
          await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: String((e as Error).message ?? e) });
          failed++;
        }
      }
    } catch (e) {
      for (const n of controls.data as { id: string }[]) await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: (e as Error).message });
    }
  }
  // Fermetures administratives : arrêté joint au message Discord de l'entreprise.
  const closures = await db.rpc('fermeture_notices_pending', { p_limit: 10 });
  if ((closures.data ?? []).length) {
    try {
      const fonts = await prepare(siteUrl);
      for (const n of closures.data as { id: string; company_id: string; data: FermetureDoc }[]) {
        try {
          const png = new Resvg(fermetureSvg(n.data), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
          const path = fermeturePath(n.company_id, n.data, n.id);
          const up = await db.storage.from('company-files').upload(path, png, { contentType: 'image/png', upsert: true });
          if (up.error) throw up.error;
          await db.rpc('company_notice_result', { p_id: n.id, p_path: path, p_error: null });
          generated++;
        } catch (e) {
          await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: String((e as Error).message ?? e) });
          failed++;
        }
      }
    } catch (e) {
      for (const n of closures.data as { id: string }[]) await db.rpc('company_notice_result', { p_id: n.id, p_path: null, p_error: (e as Error).message });
    }
  }
  // Radiations validées : fiche jointe au message du salon.
  const rads = await db.rpc('radiation_notices_pending', { p_limit: 10 });
  if ((rads.data ?? []).length) {
    try {
      const fonts = await prepare(siteUrl);
      for (const n of rads.data as { id: string; request_id: string; data: RadiationDoc }[]) {
        try {
          const png = new Resvg(radiationSvg(n.data), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 1.4 } }).render().asPng();
          const path = radiationPath(n.request_id, n.data.ref);
          const up = await db.storage.from('radiations').upload(path, png, { contentType: 'image/png', upsert: true });
          if (up.error) throw up.error;
          await db.rpc('radiation_notice_result', { p_id: n.id, p_path: path, p_error: null });
          generated++;
        } catch (e) {
          await db.rpc('radiation_notice_result', { p_id: n.id, p_path: null, p_error: String((e as Error).message ?? e) });
          failed++;
        }
      }
    } catch (e) {
      for (const n of rads.data as { id: string }[]) await db.rpc('radiation_notice_result', { p_id: n.id, p_path: null, p_error: (e as Error).message });
    }
  }
  if ((docs ?? []).length) {
    let fonts: Uint8Array[];
    try { fonts = await prepare(siteUrl); } catch (e) {
      for (const d of docs as { id: string }[]) await db.rpc('budget_document_result', { p_id: d.id, p_path: null, p_error: (e as Error).message });
      return json({ error: (e as Error).message }, 500);
    }
    for (const d of docs as { id: string; kind: BudgetDocKind; account_id: string | null; ref: string; data: unknown }[]) {
      try {
        const png = new Resvg(docSvg(d.kind, d.data, templates[d.kind]), { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: 2 } }).render().asPng();
        const path = docPath(d.account_id ?? 'tests', d.ref, d.id);
        const up = await db.storage.from('budget-docs').upload(path, png, { contentType: 'image/png', upsert: true });
        if (up.error) throw up.error;
        await db.rpc('budget_document_result', { p_id: d.id, p_path: path, p_error: null });
        generated++;
      } catch (e) {
        await db.rpc('budget_document_result', { p_id: d.id, p_path: null, p_error: String((e as Error).message ?? e) });
        failed++;
      }
    }
  }
  return json({ generated, failed, tick: tick.data ?? tick.error?.message });
});
