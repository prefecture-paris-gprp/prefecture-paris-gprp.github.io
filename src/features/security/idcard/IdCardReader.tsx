import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type { Worker } from 'tesseract.js';
import { ImageUp, RefreshCw, ScanLine } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { SelectField, TextField } from '@/components/ui/Field';
import { errorMessage } from '@/lib/errors';
import { PHOTO_ZONE, ZONES, type IdCardFields, type Rect } from './parse';
import { createReader, cropPhoto, findCard, loadImage, readCard } from './reader';

/** fields : informations retenues ; ocr : telles que lues ; doubtful : champs lus avec un doute ; source : capture d'origine. */
export interface IdCardResult { fields: IdCardFields; photo: Blob; ocr: IdCardFields; doubtful: (keyof IdCardFields)[]; source: Blob }

const LABELS: Record<keyof IdCardFields, string> = {
  last_name: 'Nom', first_name: 'Prénoms', birth_date: 'Date de naissance', sex: 'Sexe', nationality: 'Nationalité', height_cm: 'Taille (cm)', id_number: 'N° du document',
};

/** Lecture d'une capture de carte d'identité : cadre ajustable, lecture des champs, photo recadrée. */
export function IdCardReader({ onClose, onUse, title = 'Lire une carte d’identité', useLabel = 'Utiliser ces informations', busy = false, note }: {
  onClose: () => void; onUse: (r: IdCardResult) => void; title?: string; useLabel?: string; busy?: boolean; note?: string;
}) {
  const [src, setSrc] = useState<{ canvas: HTMLCanvasElement; url: string } | null>(null);
  const [frame, setFrame] = useState<Rect>({ x: 0, y: 0, w: 1, h: 1 });
  const [readFrame, setReadFrame] = useState<Rect | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [fields, setFields] = useState<IdCardFields | null>(null);
  const [doubtful, setDoubtful] = useState<(keyof IdCardFields)[]>([]);
  const [ocr, setOcr] = useState<{ fields: IdCardFields; doubtful: (keyof IdCardFields)[]; source: Blob } | null>(null);
  const sourceRef = useRef<Blob | null>(null);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const worker = useRef<Promise<Worker> | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => () => { void worker.current?.then((w) => w.terminate()); }, []);
  useEffect(() => () => { if (src) URL.revokeObjectURL(src.url); }, [src]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);

  const read = useCallback(async (canvas: HTMLCanvasElement, f: Rect) => {
    setError(null); setProgress('Chargement du moteur de lecture…'); setReadFrame(f);
    try {
      worker.current ??= createReader();
      const w = await worker.current;
      const [res, blob] = await Promise.all([readCard(w, canvas, f, (n, t) => setProgress(`Lecture de la carte… ${n}/${t}`)), cropPhoto(canvas, f)]);
      setFields(res.fields); setDoubtful(res.doubtful); setOcr({ fields: { ...res.fields }, doubtful: res.doubtful, source: sourceRef.current! }); setPhoto({ blob, url: URL.createObjectURL(blob) });
      if (!res.fields.last_name) setError('Le nom n’a pas pu être lu : vérifiez le cadre de la carte ou saisissez les informations.');
    } catch (e) {
      worker.current = null;
      setError(`Lecture impossible : ${errorMessage(e)}`);
    } finally { setProgress(null); }
  }, []);

  const load = useCallback(async (file: Blob) => {
    if (!file.type.startsWith('image/')) { setError('Choisissez une image (capture d’écran ou photo de la carte).'); return; }
    try {
      const canvas = await loadImage(file);
      const f = findCard(canvas);
      sourceRef.current = file;
      setSrc({ canvas, url: URL.createObjectURL(file) }); setFrame(f); setFields(null); setPhoto(null);
      await read(canvas, f);
    } catch (e) { setError(errorMessage(e)); }
  }, [read]);

  // Coller une capture (Ctrl+V) pendant que la fenêtre est ouverte.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
      const f = item?.getAsFile();
      if (f) { e.preventDefault(); void load(f); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [load]);

  const moved = readFrame && JSON.stringify(readFrame) !== JSON.stringify(frame);
  const set = (k: keyof IdCardFields) => (e: { target: { value: string } }) => { setFields((f) => f && { ...f, [k]: e.target.value }); setDoubtful((d) => d.filter((x) => x !== k)); };
  const hint = (k: keyof IdCardFields) => (doubtful.includes(k) ? 'À vérifier' : undefined);

  return (
    <Modal open size="lg" title={title} onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      {src && <Button variant="secondary" onClick={() => fileInput.current?.click()}><ImageUp /> Autre image</Button>}
      <Button loading={busy} disabled={!fields || !photo || !ocr || !!progress || !fields.last_name.trim()}
        onClick={() => fields && photo && ocr && onUse({ fields, photo: photo.blob, ocr: ocr.fields, doubtful: ocr.doubtful, source: ocr.source })}>{useLabel}</Button>
    </>}>
      <input ref={fileInput} type="file" accept="image/*" className="hidden" aria-label="Image de la carte"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f); }} />
      {!src ? (
        <button type="button" onClick={() => fileInput.current?.click()}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void load(f); }}
          className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-border px-6 py-10 text-center text-sm hover:border-primary">
          <ScanLine className="h-8 w-8 text-primary" />
          <span className="font-medium">Collez la capture de la carte (Ctrl+V), déposez-la ici ou cliquez pour la choisir</span>
          <span className="text-muted">{note ?? 'Sur téléphone : prenez la carte en photo. La lecture se fait dans votre navigateur ; seule la photo d’identité est conservée.'}</span>
        </button>
      ) : (
        <div className="grid gap-5 md:grid-cols-[1.25fr_1fr]">
          <div>
            <FrameEditor url={src.url} frame={frame} onChange={setFrame} />
            <p className="mt-2 text-xs text-muted">Le cadre bleu doit entourer la carte : faites glisser le cadre ou ses coins si besoin, puis relisez.</p>
            {moved && !progress && <Button size="sm" className="mt-2" variant="secondary" onClick={() => void read(src.canvas, frame)}><RefreshCw /> Relire avec ce cadre</Button>}
          </div>
          <div className="space-y-3">
            {progress && <Alert tone="info">{progress}</Alert>}
            {error && <Alert tone="warning">{error}</Alert>}
            {fields && (<>
              <div className="flex items-start gap-3">
                {photo && <img src={photo.url} alt="Photo d’identité lue sur la carte" className="w-24 rounded-md border border-border" />}
                <p className="text-xs text-muted">Vérifiez chaque information avec la carte avant de l’utiliser. Les champs marqués « À vérifier » ont été lus avec un doute.</p>
              </div>
              <div className="grid grid-cols-2 gap-x-3">
                <div className="col-span-2"><TextField label={LABELS.last_name} value={fields.last_name} onChange={set('last_name')} hint={hint('last_name')} /></div>
                <div className="col-span-2"><TextField label={LABELS.first_name} value={fields.first_name} onChange={set('first_name')} hint={hint('first_name')} /></div>
                <TextField label={LABELS.birth_date} type="date" value={fields.birth_date} onChange={set('birth_date')} hint={hint('birth_date')} />
                <SelectField label={LABELS.sex} value={fields.sex} onChange={set('sex')} hint={hint('sex')}>
                  <option value="">—</option><option value="M">M</option><option value="F">F</option><option value="X">X</option>
                </SelectField>
                <TextField label={LABELS.nationality} value={fields.nationality} onChange={set('nationality')} hint={hint('nationality')} />
                <TextField label={LABELS.height_cm} inputMode="numeric" value={fields.height_cm} onChange={set('height_cm')} hint={hint('height_cm')} />
                <div className="col-span-2"><TextField label={LABELS.id_number} value={fields.id_number} onChange={(e) => set('id_number')({ target: { value: e.target.value.toUpperCase() } })}
                  hint={hint('id_number') ?? (/[O0I1]/.test(fields.id_number) ? 'Vérifiez les O (lettre) et 0 (zéro), I et 1 : la lecture peut les confondre.' : undefined)} /></div>
              </div>
            </>)}
          </div>
        </div>
      )}
      {!src && error && <div className="mt-3"><Alert tone="warning">{error}</Alert></div>}
    </Modal>
  );
}

type Drag = { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; x: number; y: number; start: Rect };

function FrameEditor({ url, frame, onChange }: { url: string; frame: Rect; onChange: (r: Rect) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const down = (mode: Drag['mode']) => (e: RPointerEvent) => {
    e.preventDefault(); e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: frame };
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current, b = box.current?.getBoundingClientRect();
    if (!d || !b) return;
    const dx = (e.clientX - d.x) / b.width, dy = (e.clientY - d.y) / b.height, s = d.start, min = 0.15;
    let { x, y, w, h } = s;
    if (d.mode === 'move') { x = Math.min(Math.max(0, s.x + dx), 1 - s.w); y = Math.min(Math.max(0, s.y + dy), 1 - s.h); }
    else {
      if (d.mode.includes('w')) { x = Math.min(Math.max(0, s.x + dx), s.x + s.w - min); w = s.x + s.w - x; }
      if (d.mode.includes('e')) w = Math.min(Math.max(min, s.w + dx), 1 - s.x);
      if (d.mode.includes('n')) { y = Math.min(Math.max(0, s.y + dy), s.y + s.h - min); h = s.y + s.h - y; }
      if (d.mode.includes('s')) h = Math.min(Math.max(min, s.h + dy), 1 - s.y);
    }
    onChange({ x, y, w, h });
  };
  const pct = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });
  return (
    <div ref={box} className="relative select-none overflow-hidden rounded-lg border border-border bg-surface-2 touch-none"
      onPointerMove={move} onPointerUp={() => { drag.current = null; }}>
      <img src={url} alt="Capture de la carte" className="block w-full" draggable={false} />
      <div className="absolute cursor-move border-2 border-primary bg-primary/5" style={pct(frame)} onPointerDown={down('move')}>
        {Object.values(ZONES).map((z, i) => <div key={i} className="pointer-events-none absolute border border-dashed border-primary/60" style={pct(z)} />)}
        <div className="pointer-events-none absolute border border-dashed border-amber-500" style={pct(PHOTO_ZONE)} />
        {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
          <span key={c} onPointerDown={down(c)} aria-hidden
            className={`absolute h-4 w-4 rounded-full border-2 border-white bg-primary shadow ${c[0] === 'n' ? '-top-2' : '-bottom-2'} ${c[1] === 'w' ? '-left-2' : '-right-2'}`}
            style={{ cursor: `${c}-resize` }} />))}
      </div>
    </div>
  );
}
