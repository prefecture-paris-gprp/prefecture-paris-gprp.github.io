// Export d'un SVG en PNG (resvg, polices du site) et en PDF (image pleine page A4).
// Chargé à la demande : le moteur de rendu n'alourdit pas le reste du site.
import wasmUrl from '@resvg/resvg-wasm/index_bg.wasm?url';
import { FONT_FILES } from '@shared/budgetDocs.ts';

let ready: Promise<{ Resvg: typeof import('@resvg/resvg-wasm').Resvg; fonts: Uint8Array[] }> | null = null;
function engine() {
  ready ??= (async () => {
    const mod = await import('@resvg/resvg-wasm');
    try { await mod.initWasm(fetch(wasmUrl)); } catch (e) { if (!String(e).includes('Already initialized')) throw e; }
    const base = import.meta.env.BASE_URL;
    const fonts = await Promise.all(FONT_FILES.map(async (f) => new Uint8Array(await (await fetch(`${base}fonts/${f}`)).arrayBuffer())));
    return { Resvg: mod.Resvg, fonts };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

export async function svgToPng(svg: string, zoom = 2): Promise<Uint8Array> {
  const { Resvg, fonts } = await engine();
  const r = new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'Inter', loadSystemFonts: false }, fitTo: { mode: 'zoom', value: zoom } });
  return r.render().asPng();
}

/** PDF A4 : l'image occupe la page (marges blanches si son format diffère). */
export async function pngToPdf(png: Uint8Array, title: string): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.setTitle(title); doc.setCreator('Préfecture de police'); doc.setProducer('Préfecture de police');
  const img = await doc.embedPng(png);
  const page = doc.addPage([595.28, 841.89]);
  const s = Math.min(595.28 / img.width, 841.89 / img.height);
  const w = img.width * s, h = img.height * s;
  page.drawImage(img, { x: (595.28 - w) / 2, y: 841.89 - h, width: w, height: h });
  return doc.save();
}

export function downloadBytes(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Image → data URL (pour l'intégrer au SVG). */
export async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(b); });
}
