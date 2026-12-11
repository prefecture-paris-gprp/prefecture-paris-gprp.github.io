import { Fragment, useEffect, useState } from 'react';
import { FileArchive, ImageDown } from 'lucide-react';
import { PdfViewer } from '@/components/ui/PdfViewer';
import { Button } from '@/components/ui/Button';
import { loadPdfjs } from '@/lib/pdfjs';
import { Spinner } from '@/components/ui/Spinner';
import { Alert } from '@/components/ui/Feedback';
import { errorMessage } from '@/lib/errors';
import { longDate, parseDispositif, parseVisas, runs, type ArreteDoc, type Run } from './arreteText';

const Runs = ({ rs }: { rs: Run[] }) => <>{rs.map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <Fragment key={i}>{r.text}</Fragment>))}</>;

/** Arrêté au modèle officiel, en PDF (composé dans le navigateur, chargé à la demande). */
export function ArretePdf({ doc }: { doc: ArreteDoc }) {
  const [out, setOut] = useState<{ bytes?: Uint8Array; error?: string }>({});
  useEffect(() => {
    let off = false;
    // L'aperçu précédent reste affiché pendant la mise à jour (aperçu en direct).
    import('./arretePdf').then(async (m) => m.buildArretePdf(doc, await m.loadArreteAssets()))
      .then((bytes) => { if (!off) setOut({ bytes }); })
      .catch((e: unknown) => { if (!off) setOut({ error: errorMessage(e) }); });
    return () => { off = true; };
  }, [doc]);
  if (out.error) return <Alert tone="danger">{out.error}</Alert>;
  if (!out.bytes) return <div className="flex justify-center py-10"><Spinner /></div>;
  return (
    <div className="space-y-3">
      <PdfViewer bytes={out.bytes} fileName={`Arrete-${doc.numero ?? 'projet'}.pdf`} />
      {!doc.projet && doc.numero && <PngPages bytes={out.bytes} name={`Arrete-${doc.numero}`} />}
    </div>
  );
}

/** Résolution des images : ≈ 2 000 px de haut (comme les arrêtés diffusés). */
const PNG_SCALE = 2.4;

async function pagePng(bytes: Uint8Array, n: number): Promise<Blob> {
  const pdfjs = await loadPdfjs();
  const pdf = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const page = await pdf.getPage(n);
  const vp = page.getViewport({ scale: PNG_SCALE });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('Image impossible à produire'))), 'image/png'));
}

function save(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = fileName; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Téléchargement de l'arrêté publié en images PNG, page par page (ou toutes en .zip). */
export function PngPages({ bytes, name }: { bytes: Uint8Array; name: string }) {
  const [pages, setPages] = useState(0);
  const [busy, setBusy] = useState<number | 'zip' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    loadPdfjs().then((pdfjs) => pdfjs.getDocument({ data: bytes.slice() }).promise).then((d) => { if (!off) setPages(d.numPages); }, () => undefined);
    return () => { off = true; };
  }, [bytes]);
  const one = async (n: number) => {
    setBusy(n); setError(null);
    try { save(await pagePng(bytes, n), `${name}-page-${n}.png`); } catch (e) { setError(errorMessage(e)); }
    setBusy(null);
  };
  const all = async () => {
    setBusy('zip'); setError(null);
    try {
      const { zipSync } = await import('fflate');
      const files: Record<string, Uint8Array> = {};
      for (let n = 1; n <= pages; n++) files[`${name}-page-${n}.png`] = new Uint8Array(await (await pagePng(bytes, n)).arrayBuffer());
      save(new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }), `${name}-pages-png.zip`);
    } catch (e) { setError(errorMessage(e)); }
    setBusy(null);
  };
  if (!pages) return null;
  return (
    <div className="rounded-lg border border-border p-3">
      <p className="mb-2 flex items-center gap-1.5 text-sm font-medium"><ImageDown className="h-4 w-4 text-muted" /> Télécharger en images (PNG)</p>
      <div className="flex flex-wrap gap-1.5">
        {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
          <Button key={n} size="sm" variant="secondary" loading={busy === n} disabled={busy !== null && busy !== n} onClick={() => void one(n)}>Page {n}</Button>))}
        {pages > 1 && <Button size="sm" variant="ghost" loading={busy === 'zip'} disabled={busy !== null && busy !== 'zip'} onClick={() => void all()}><FileArchive /> Toutes (.zip)</Button>}
      </div>
      {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Même contenu en page web (lisible sur téléphone, recherche dans la page). */
export function ArreteHtml({ doc }: { doc: ArreteDoc }) {
  const visas = parseVisas(doc.visas);
  return (
    <div className="space-y-3 text-[15px] leading-relaxed">
      <p className="font-serif font-bold">Le Préfet de police,</p>
      {visas.map((v, i) => <p key={i}><Runs rs={v} /></p>)}
      <p className="pt-2 font-bold">ARRÊTE :</p>
      {parseDispositif(doc.dispositif).map((b, i) => {
        if (b.type === 'titre') return <h3 key={i} className={`font-serif font-bold uppercase ${b.gap ? 'pt-2' : ''}`}>{b.text}</h3>;
        if (b.type === 'article') return <h4 key={i} className={`font-serif font-bold ${b.gap ? 'pt-1' : ''}`}>{b.text}</h4>;
        if (b.type === 'list') return <ul key={i} className="list-disc space-y-1 pl-6">{b.items.map((it, j) => <li key={j}><Runs rs={it} /></li>)}</ul>;
        return <p key={i} className="text-justify">{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Runs rs={l} /></Fragment>)}</p>;
      })}
      <div className="pt-6 text-right text-sm">
        <p>Fait à Paris, le {longDate(doc.faitLe)}.</p>
        <p className="mt-3">{doc.signature.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => <Fragment key={i}>{i > 0 && <br />}<Runs rs={runs(l)} /></Fragment>)}</p>
        {doc.signataire.trim() && <p className="font-serif font-bold">{doc.signataire}</p>}
      </div>
    </div>
  );
}
