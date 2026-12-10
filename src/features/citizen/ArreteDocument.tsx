import { Fragment, useEffect, useState } from 'react';
import { PdfViewer } from '@/components/ui/PdfViewer';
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
  return <PdfViewer bytes={out.bytes} fileName={`Arrete-${doc.numero ?? 'projet'}.pdf`} />;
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
