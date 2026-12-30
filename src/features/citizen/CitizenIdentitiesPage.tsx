import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BadgeCheck, Ban, Check, IdCard, Pencil, Search, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Modal';
import { SelectField, TextField } from '@/components/ui/Field';
import { errorMessage } from '@/lib/errors';
import { useToast } from '@/components/ui/Toast';
import { formatDate, formatDateTime } from '@/lib/format';
import { IDENTITY_STATUS, reasonLabel, type IdentityStatus } from './api';

interface Row {
  profile_id: string; discord_username: string | null; discord_id: string | null; last_name: string; first_name: string; birth_date: string;
  sex: string | null; nationality: string | null; height_cm: number | null; id_number: string; image_path: string; ocr: Record<string, string>;
  review_reasons: string[]; status: IdentityStatus; auto_verified: boolean; submitted_at: string; decided_at: string | null;
  decided_by_name: string | null; decision_note: string | null; requests: number;
}
type Decision = 'verifier' | 'refuser' | 'retirer';

/** Cartes d'identité envoyées par les citoyens (permission citizens.identities). */
export function CitizenIdentitiesPage() {
  const toast = useToast();
  const [params] = useSearchParams();
  const focus = params.get('id');
  const [tab, setTab] = useState<'a_verifier' | 'tout'>('a_verifier');
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Row | null>(null);
  const [act, setAct] = useState<{ r: Row; d: Decision } | null>(null);
  const q = useQuery(async () => {
    const rows = unwrap(await supabase.rpc('citizen_identities_list')) as Row[];
    const signed = rows.length ? (await supabase.storage.from('citizen-ids').createSignedUrls(rows.map((r) => r.image_path), 3600)).data ?? [] : [];
    return { rows, urls: Object.fromEntries(signed.filter((s) => s.path && s.signedUrl).map((s) => [s.path!, s.signedUrl])) as Record<string, string> };
  }, []);
  useEffect(() => { if (focus) document.getElementById(`id-${focus}`)?.scrollIntoView({ block: 'center' }); }, [focus, q.data]);
  const pending = q.data?.rows.filter((r) => r.status === 'a_verifier').length ?? 0;
  return (
    <>
      <PageHeader eyebrow="Espace citoyen" title="Identités des citoyens"
        subtitle="Cartes d’identité envoyées pour finaliser les comptes citoyens. Une lecture nette et non retouchée est validée automatiquement ; les autres attendent votre contrôle." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {([['a_verifier', `À vérifier (${pending})`], ['tout', 'Toutes']] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
            className={`rounded-full border px-3 py-1 text-sm ${tab === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>{l}</button>))}
        <label className="ml-auto flex min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-border bg-surface px-3 sm:flex-none">
          <Search className="h-4 w-4 text-muted" />
          <input type="search" aria-label="Rechercher" placeholder="Nom, n° de carte, Discord…" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
      </div>
      <AsyncView state={q}>{({ rows, urls }) => {
        const s = search.trim().toLowerCase();
        const items = rows.filter((r) => (tab === 'tout' || r.status === 'a_verifier')
          && (!s || `${r.last_name} ${r.first_name} ${r.id_number} ${r.discord_username ?? ''}`.toLowerCase().includes(s)));
        if (!items.length) return <EmptyState icon={<IdCard />} title={tab === 'a_verifier' ? 'Aucune carte à vérifier' : 'Aucune carte'} />;
        return (
          <ul className="space-y-3">{items.map((r) => {
            const st = IDENTITY_STATUS[r.status];
            const diff = (k: string, v: string) => r.ocr[k] !== undefined && String(r.ocr[k]).toUpperCase().trim() !== v.toUpperCase().trim();
            const line = (label: string, k: string, v: string, shown = v) => (
              <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">{label}</dt>
                <dd className="min-w-0 font-medium">{shown}{diff(k, v) && <span className="ml-1 text-xs font-normal text-warning">(lu : {r.ocr[k] || '—'})</span>}</dd></div>);
            return (
              <li key={r.profile_id} id={`id-${r.profile_id}`} className={`rounded-xl border bg-surface p-4 shadow-sm ${r.profile_id === focus ? 'border-primary ring-2 ring-primary/30' : 'border-border'}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={st.tone}>{st.label}</Badge>
                  {r.status === 'verifie' && <span className="text-muted">{r.auto_verified ? 'automatiquement' : `par ${r.decided_by_name ?? '—'}`}</span>}
                  <span className="ml-auto text-muted">Envoyée le {formatDateTime(r.submitted_at)}</span>
                </div>
                <div className="mt-3 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  {urls[r.image_path]
                    ? <a href={urls[r.image_path]} target="_blank" rel="noopener noreferrer"><img src={urls[r.image_path]} alt={`Carte de ${r.last_name}`} className="w-full rounded-lg border border-border bg-surface-2 object-contain" /></a>
                    : <div className="h-40 rounded-lg bg-surface-2" />}
                  <div className="space-y-3 text-sm">
                    <dl className="space-y-1">
                      {line('Nom', 'last_name', r.last_name)}
                      {line('Prénoms', 'first_name', r.first_name)}
                      {line('Date de naissance', 'birth_date', r.birth_date, formatDate(r.birth_date))}
                      {line('N° du document', 'id_number', r.id_number)}
                      <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Sexe · nationalité</dt><dd>{[r.sex, r.nationality, r.height_cm ? `${r.height_cm} cm` : null].filter(Boolean).join(' · ') || '—'}</dd></div>
                      <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Compte Discord</dt><dd className="min-w-0 break-all">{r.discord_username ?? '—'} <span className="font-mono text-xs text-muted">{r.discord_id}</span></dd></div>
                      <div className="flex gap-2"><dt className="w-36 shrink-0 text-muted">Rendez-vous</dt><dd>{r.requests}</dd></div>
                    </dl>
                    {r.review_reasons.length > 0 && <ul className="space-y-0.5 rounded-lg bg-warning/10 px-3 py-2 text-xs">{r.review_reasons.map((x) => <li key={x}>• {reasonLabel(x)}</li>)}</ul>}
                    {r.decision_note && <p className="text-xs text-muted">Décision : {r.decision_note}</p>}
                    <div className="flex flex-wrap gap-1.5">
                      {r.status !== 'verifie' && <Button size="sm" onClick={() => setAct({ r, d: 'verifier' })}><Check /> Valider</Button>}
                      {r.status === 'a_verifier' && <Button size="sm" variant="secondary" onClick={() => setAct({ r, d: 'refuser' })}><X /> Refuser</Button>}
                      {r.status === 'verifie' && <Button size="sm" variant="secondary" onClick={() => setAct({ r, d: 'retirer' })}><Ban /> Retirer la vérification</Button>}
                      <Button size="sm" variant="ghost" onClick={() => setEdit(r)}><Pencil /> Corriger</Button>
                    </div>
                  </div>
                </div>
              </li>);
          })}</ul>);
      }}</AsyncView>
      {edit && <CorrectModal row={edit} onClose={() => setEdit(null)} onDone={async () => { setEdit(null); toast('success', 'Identité corrigée'); await q.reload(); }} />}
      <ConfirmDialog open={!!act} tone={act?.d === 'verifier' ? 'primary' : 'danger'} reason={act?.d === 'verifier' ? 'optional' : 'required'}
        title={act?.d === 'verifier' ? 'Valider l’identité' : act?.d === 'refuser' ? 'Refuser la carte' : 'Retirer la vérification'}
        confirmLabel={act?.d === 'verifier' ? 'Valider' : act?.d === 'refuser' ? 'Refuser' : 'Retirer'}
        message={act && <>{act.d === 'verifier' ? <><BadgeCheck className="mr-1 inline h-4 w-4 text-success" />Le compte de </> : 'Le citoyen '}
          <strong>{act.r.first_name.split(',')[0]} {act.r.last_name}</strong>{act.d === 'verifier' ? ' sera finalisé : il pourra demander des rendez-vous.' : ' sera prévenu avec le motif et pourra envoyer une nouvelle carte.'}</>}
        onClose={() => setAct(null)}
        onConfirm={async (note) => {
          unwrap(await supabase.rpc('citizen_identity_decide', { p_user: act!.r.profile_id, p_decision: act!.d, p_note: note || null }));
          toast('success', act!.d === 'verifier' ? 'Identité validée' : 'C’est fait'); await q.reload();
        }} />
    </>
  );
}

/** Correction à la main d'une lecture erronée (ex. lettre O lue à la place du chiffre 0). */
function CorrectModal({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => Promise<void> }) {
  const [v, setV] = useState({
    last_name: row.last_name, first_name: row.first_name, birth_date: row.birth_date, sex: row.sex ?? '',
    nationality: row.nationality ?? '', height_cm: row.height_cm ? String(row.height_cm) : '', id_number: row.id_number,
  });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const lu = (k: string) => (row.ocr[k] !== undefined && String(row.ocr[k]) !== String(v[k as keyof typeof v]) ? `Lu sur la carte : ${row.ocr[k] || '—'}` : undefined);
  const save = async () => {
    setBusy(true); setError(null);
    try { unwrap(await supabase.rpc('citizen_identity_correct', { p_user: row.profile_id, p_fields: v, p_note: note || null })); await onDone(); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open size="md" title="Corriger l’identité" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={!v.last_name.trim() || !v.first_name.trim() || !v.id_number.trim()} onClick={() => void save()}>Enregistrer</Button>
    </>}>
      <p className="mb-3 text-sm text-muted">Comparez avec la capture de la carte. Attention aux confusions de lecture : O (lettre) et 0 (zéro), I et 1, S et 5, B et 8.</p>
      <div className="grid grid-cols-2 gap-x-3">
        <div className="col-span-2"><TextField label="Nom" value={v.last_name} onChange={set('last_name')} hint={lu('last_name')} /></div>
        <div className="col-span-2"><TextField label="Prénoms" value={v.first_name} onChange={set('first_name')} hint={lu('first_name')} /></div>
        <TextField label="Date de naissance" type="date" value={v.birth_date} onChange={set('birth_date')} hint={lu('birth_date')} />
        <SelectField label="Sexe" value={v.sex} onChange={set('sex')}>
          <option value="">—</option><option value="M">M</option><option value="F">F</option><option value="X">X</option>
        </SelectField>
        <TextField label="Nationalité" value={v.nationality} onChange={set('nationality')} />
        <TextField label="Taille (cm)" inputMode="numeric" value={v.height_cm} onChange={set('height_cm')} />
        <div className="col-span-2"><TextField label="N° du document" value={v.id_number} onChange={(e) => setV((x) => ({ ...x, id_number: e.target.value.toUpperCase() }))} hint={lu('id_number')} /></div>
        <div className="col-span-2"><TextField label="Motif de la correction (facultatif)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </Modal>
  );
}
