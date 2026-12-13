import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronDown, ChevronRight, Plus, Save, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Modal';
import { TextArea, TextField } from '@/components/ui/Field';
import { PdfViewer } from '@/components/ui/PdfViewer';
import { Spinner } from '@/components/ui/Spinner';
import { useToast } from '@/components/ui/Toast';
import { errorMessage, invokeError } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { dayKey } from '@/features/calendar/dates';
import { PngPages } from '@/features/citizen/ArreteDocument';
import { DOC_TYPES, emptyContent, fileBase, officialOf, withDefaults, type AiDocument, type DocContent } from './aiDoc';

/** Page d'un document rédigé avec l'IA (id = « nouveau » pour en créer un). */
export function AiDocPage() {
  const { id = 'nouveau' } = useParams();
  const q = useQuery(async () => {
    if (id === 'nouveau') return { doc: null as AiDocument | null, found: true };
    const doc = unwrap(await supabase.from('ai_documents').select('*').eq('id', id).maybeSingle()) as AiDocument | null;
    return { doc, found: !!doc };
  }, [id]);
  return (
    <AsyncView state={q}>{(d) => d.found
      ? <AiDocEditor key={d.doc?.id ?? 'nouveau'} doc={d.doc} />
      : <EmptyState title="Document introuvable"><Link className="underline" to="/generateur?onglet=ia">Retour aux documents rédigés</Link></EmptyState>}
    </AsyncView>
  );
}

function AiDocEditor({ doc }: { doc: AiDocument | null }) {
  const { profile, can } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const today = dayKey(new Date());
  const [c, setC] = useState<DocContent>(() => (doc ? withDefaults(doc.content, today) : emptyContent(today, profile?.rp_name ?? '')));
  const [title, setTitle] = useState(doc?.title ?? '');
  const [saved, setSaved] = useState(() => JSON.stringify({ c: doc ? withDefaults(doc.content, today) : null, t: doc?.title ?? '' }));
  const [undo, setUndo] = useState<DocContent | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const up = (patch: Partial<DocContent>) => setC((x) => ({ ...x, ...patch }));
  const dirty = JSON.stringify({ c, t: title }) !== saved;
  const canDelete = !!doc && (can({ all: ['docgen.manage'] }) || (doc.created_by === profile?.id && can({ all: ['docgen.use'] })));

  // Aperçu recomposé une demi-seconde après la dernière modification.
  const [live, setLive] = useState(c);
  useEffect(() => { const t = window.setTimeout(() => setLive(c), 500); return () => window.clearTimeout(t); }, [c]);
  const official = useMemo(() => officialOf(live), [live]);

  const save = async () => {
    setBusy(true);
    try {
      const t = title.trim() || [c.typeDocument, c.objet].filter(Boolean).join(' — ').slice(0, 160) || 'Document';
      const id = unwrap(await supabase.rpc('ai_document_save', { p_id: doc?.id ?? null, p_type: c.typeDocument.trim() || 'Document', p_title: t, p_content: c })) as string;
      setTitle(t); setSaved(JSON.stringify({ c, t }));
      toast('success', 'Document enregistré');
      if (!doc) navigate(`/generateur/ia/${id}`, { replace: true });
    } catch (e) { toast('danger', errorMessage(e)); }
    setBusy(false);
  };

  return (
    <>
      <PageHeader eyebrow={doc ? `${doc.ref} · ${doc.doc_type}` : 'Générateur de documents'} title={doc ? doc.title : 'Rédiger un document avec l’IA'}
        subtitle={doc ? `Rédigé par ${doc.created_by_name ?? '—'} le ${formatDateTime(doc.created_at)}${doc.updated_by_name ? ` · modifié le ${formatDateTime(doc.updated_at)}` : ''}`
          : 'Tout type de document sur le papier officiel des arrêtés : l’IA adapte le gabarit au document voulu, vous relisez et modifiez avant d’enregistrer.'}
        actions={<div className="flex flex-wrap gap-2">
          <Link to="/generateur?onglet=ia"><Button variant="secondary"><ArrowLeft /> Documents rédigés</Button></Link>
          {canDelete && <Button variant="danger" onClick={() => setConfirm(true)}><Trash2 /> Retirer</Button>}
          <Button loading={busy} disabled={!c.corps.trim() || (!!doc && !dirty)} onClick={() => void save()}><Save /> Enregistrer</Button>
        </div>} />
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="min-w-0 space-y-6">
          <AiPanel current={c} onDraft={(d) => { setUndo(c); setC(d); if (!title.trim()) setTitle([d.typeDocument, d.objet].filter(Boolean).join(' — ').slice(0, 160)); }} />
          {undo && <Alert tone="info">Document rédigé par l’IA : relisez-le avant de l’enregistrer.{' '}
            <button type="button" className="inline-flex items-center gap-1 underline" onClick={() => { setC(undo); setUndo(null); }}><Undo2 className="h-3.5 w-3.5" /> Revenir à la version précédente</button></Alert>}
          <TemplateFields c={c} up={up} title={title} setTitle={setTitle} />
        </div>
        <div className="min-w-0">
          <div className="xl:sticky xl:top-4">
            {c.corps.trim() ? <OfficialPreview doc={official} name={fileBase(live, doc?.ref)} />
              : <Card title="Aperçu"><p className="text-sm text-muted">Décrivez le document à l’IA ou écrivez le corps du texte : l’aperçu au modèle officiel s’affiche ici.</p></Card>}
          </div>
        </div>
      </div>
      <ConfirmDialog open={confirm} tone="danger" title="Retirer ce document" reason="optional" confirmLabel="Retirer"
        message="Le document n’apparaîtra plus dans la liste. Il reste conservé dans l’historique."
        onClose={() => setConfirm(false)} onConfirm={async (reason) => {
          try { unwrap(await supabase.rpc('ai_document_delete', { p_id: doc!.id, p_reason: reason || null })); toast('success', 'Document retiré'); navigate('/generateur?onglet=ia'); }
          catch (e) { toast('danger', errorMessage(e)); }
        }} />
    </>
  );
}

/** Demande à l'IA : type de document + description (+ document actuel à reprendre). */
function AiPanel({ current, onDraft }: { current: DocContent; onDraft: (d: DocContent) => void }) {
  const toast = useToast();
  const hasDoc = !!current.corps.trim();
  const [type, setType] = useState(hasDoc ? current.typeDocument : '');
  const [demande, setDemande] = useState('');
  const [fromDoc, setFromDoc] = useState(hasDoc);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (hasDoc) setFromDoc(true); }, [hasDoc]);

  const run = async () => {
    setBusy(true); setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('document-ai', { body: { type: type.trim(), demande: demande.trim(), brouillon: fromDoc && hasDoc ? current : null } });
      if (err) throw new Error(await invokeError(err));
      const d = (data as { doc?: DocContent }).doc;
      if (!d) throw new Error('Réponse vide');
      onDraft({ ...d, numero: current.numero || d.numero, date: d.date || current.date });
      setDemande('');
      toast('success', 'Document rédigé');
    } catch (e) { setError(errorMessage(e)); }
    setBusy(false);
  };

  return (
    <Card title={hasDoc ? 'Modifier avec l’IA' : 'Rédiger avec l’IA'} icon={<Sparkles />}>
      <div className="space-y-3">
        <div>
          <TextField label="Type de document" maxLength={120} value={type} onChange={(e) => setType(e.target.value)} placeholder="Note de service, convocation, attestation…" list="doc-types"
            hint="Choisissez dans la liste ou écrivez n’importe quel type : l’IA adapte l’intitulé, l’en-tête et la mise en forme." />
          <datalist id="doc-types">{DOC_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {DOC_TYPES.slice(0, 8).map((t) => (
              <button key={t} type="button" onClick={() => setType(t)}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${type === t ? 'border-primary bg-primary-soft text-primary' : 'border-border text-muted hover:text-ink'}`}>{t}</button>))}
          </div>
        </div>
        <TextArea label={hasDoc && fromDoc ? 'Ce qu’il faut changer' : 'Ce que vous voulez'} rows={6} maxLength={6000} value={demande} onChange={(e) => setDemande(e.target.value)}
          placeholder={hasDoc && fromDoc ? 'Ex. : ajoute une rubrique sur les horaires, ton plus ferme, signature du directeur de cabinet…'
            : 'Ex. : convoquer l’agent Jean DUPONT le lundi 15 décembre à 10 h au bureau du directeur de cabinet pour un entretien disciplinaire ; rappeler qu’il peut se faire assister.'}
          hint="Destinataires, dates, lieux, personnes, ton, signataire… Plus c’est précis, meilleur est le résultat." />
        {hasDoc && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={fromDoc} onChange={(e) => setFromDoc(e.target.checked)} />
          <span>Partir du document actuel (sinon l’IA repart de zéro)</span>
        </label>}
        {error && <Alert tone="danger">{error}</Alert>}
        <Button loading={busy} disabled={!demande.trim()} onClick={() => void run()}><Sparkles /> {busy ? 'Rédaction…' : hasDoc && fromDoc ? 'Appliquer' : 'Rédiger'}</Button>
      </div>
    </Card>
  );
}

/** Gabarit éditable : chaque partie du papier officiel peut être modifiée ou vidée. */
function TemplateFields({ c, up, title, setTitle }: { c: DocContent; up: (p: Partial<DocContent>) => void; title: string; setTitle: (t: string) => void }) {
  const [open, setOpen] = useState(true);
  const setMeta = (i: number, patch: Partial<DocContent['meta'][number]>) => up({ meta: c.meta.map((m, j) => (j === i ? { ...m, ...patch } : m)) });
  return (
    <Card title={<button type="button" className="flex items-center gap-1.5" onClick={() => setOpen(!open)}>{open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />} Gabarit et texte</button>}>
      {open && <div className="space-y-4">
        <TextField label="Titre (pour la liste)" maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Rempli automatiquement si vide" />
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Type" maxLength={80} value={c.typeDocument} onChange={(e) => up({ typeDocument: e.target.value })} />
          <TextField label="Intitulé" maxLength={120} value={c.intitule} onChange={(e) => up({ intitule: e.target.value.toLocaleUpperCase('fr-FR') })} placeholder="NOTE DE SERVICE" />
          <TextField label="Numéro" maxLength={40} value={c.numero} onChange={(e) => up({ numero: e.target.value })} placeholder="Facultatif" />
        </div>
        <TextField label="Objet (centré sous l’intitulé)" maxLength={300} value={c.objet} onChange={(e) => up({ objet: e.target.value })} />
        <div>
          <p className="field-label">Mentions d’en-tête</p>
          <div className="space-y-2">
            {c.meta.map((m, i) => (
              <div key={i} className="flex gap-2">
                <input aria-label={`Libellé ${i + 1}`} className="field-input w-40 shrink-0" placeholder="Destinataires" value={m.label} maxLength={60} onChange={(e) => setMeta(i, { label: e.target.value })} />
                <input aria-label={`Valeur ${i + 1}`} className="field-input min-w-0" placeholder="Tous les agents" value={m.value} maxLength={600} onChange={(e) => setMeta(i, { value: e.target.value })} />
                <Button variant="ghost" size="sm" aria-label="Retirer la mention" onClick={() => up({ meta: c.meta.filter((_, j) => j !== i) })}><X /></Button>
              </div>))}
            <Button variant="secondary" size="sm" onClick={() => up({ meta: [...c.meta, { label: '', value: '' }] })}><Plus /> Ajouter une mention</Button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Formule d’autorité" maxLength={120} value={c.autorite} onChange={(e) => up({ autorite: e.target.value })} placeholder="Le Préfet de police, (vide = aucune)" />
          <TextField label="Formule avant le corps" maxLength={60} value={c.formule} onChange={(e) => up({ formule: e.target.value })} placeholder="ARRÊTE : / DÉCIDE : (vide = aucune)" />
        </div>
        <TextArea label="Préambule (visas, considérants, formule d’appel)" rows={4} value={c.preambule} onChange={(e) => up({ preambule: e.target.value })}
          hint="Un paragraphe par ligne ; le premier mot en capitales (VU, CONSIDÉRANT…) est mis en gras." />
        <TextArea label="Corps du document" required rows={14} value={c.corps} onChange={(e) => up({ corps: e.target.value })}
          hint="« # Intertitre », « ARTICLE 1 — Titre », « TITRE I — … », « - élément » pour une liste, **gras**, ligne vide = nouveau paragraphe." />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={c.sautDePage} onChange={(e) => up({ sautDePage: e.target.checked })} /> Commencer le corps sur une nouvelle page (comme les arrêtés)</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Fait à" maxLength={60} value={c.faitA} onChange={(e) => up({ faitA: e.target.value })} placeholder="Paris (vide = pas de ligne « Fait à »)" />
          <TextField label="Date" type="date" value={c.date} onChange={(e) => up({ date: e.target.value })} />
        </div>
        <TextArea label="Signature (lignes au-dessus du nom)" rows={3} value={c.signature} onChange={(e) => up({ signature: e.target.value })} placeholder={'Pour le préfet de police,\nLe directeur de cabinet,'} />
        <TextField label="Signataire" maxLength={120} value={c.signataire} onChange={(e) => up({ signataire: e.target.value })} />
      </div>}
    </Card>
  );
}

/** Aperçu PDF au modèle officiel (composé dans le navigateur) + export en images. */
function OfficialPreview({ doc, name }: { doc: ReturnType<typeof officialOf>; name: string }) {
  const [out, setOut] = useState<{ bytes?: Uint8Array; error?: string }>({});
  useEffect(() => {
    let off = false;
    import('@/features/citizen/arretePdf').then(async (m) => m.buildOfficialPdf(doc, await m.loadArreteAssets()))
      .then((bytes) => { if (!off) setOut({ bytes }); })
      .catch((e: unknown) => { if (!off) setOut({ error: errorMessage(e) }); });
    return () => { off = true; };
  }, [doc]);
  if (out.error) return <Alert tone="danger">{out.error}</Alert>;
  if (!out.bytes) return <div className="flex justify-center py-10"><Spinner /></div>;
  return (
    <div className="space-y-3">
      <PdfViewer bytes={out.bytes} fileName={`${name}.pdf`} />
      <PngPages bytes={out.bytes} name={name} />
    </div>
  );
}
