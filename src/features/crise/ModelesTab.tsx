import { useMemo, useState } from 'react';
import { Archive, BookOpen, Copy, FilePlus2, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Card } from '@/components/ui/Card';
import { Alert, Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import {
  CATEGORIES, GRAVITY, PRIORITY, delayLabel, type Category, type Famille, type Gravity, type Modele, type ModeleMission, type ModeleService, type Priority,
} from './api';
import { FAMILLES, riskValue } from './risk';
import { GravityBadge, Info, PriorityBadge, Prose, TypeBadge } from './components';
import { RiskFields } from './DispositifForm';

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const matches = (m: Modele, q: string) => !q || norm(`${m.name} ${m.code} ${m.subcategory ?? ''} ${m.nature ?? ''} ${CATEGORIES[m.category]}`).includes(norm(q));

function useFilter(modeles: Modele[]) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<Category | ''>('');
  const list = modeles.filter((m) => (!cat || m.category === cat) && matches(m, q));
  const bar = (
    <div className="flex flex-col gap-2 sm:flex-row">
      <label className="relative flex-1"><span className="sr-only">Rechercher un modèle</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (incendie, SEVESO, manifestation…)"
          className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm outline-none focus:border-primary" /></label>
      <select value={cat} onChange={(e) => setCat(e.target.value as Category | '')} aria-label="Catégorie"
        className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"><option value="">Toutes les catégories</option>
        {(Object.keys(CATEGORIES) as Category[]).map((k) => <option key={k} value={k}>{CATEGORIES[k]}</option>)}</select>
    </div>
  );
  return { list, bar };
}

function grouped(list: Modele[]) {
  return (Object.keys(CATEGORIES) as Category[]).map((c) => ({ c, items: list.filter((m) => m.category === c) })).filter((g) => g.items.length > 0);
}

/** Choix du modèle au moment de créer un dispositif. */
export function ModelePicker({ modeles, onPick, onClose }: { modeles: Modele[]; onPick: (m: Modele | null) => void; onClose: () => void }) {
  const { list, bar } = useFilter(modeles.filter((m) => m.active));
  return (
    <Modal open size="lg" title="Nouveau dispositif" onClose={onClose}>
      <div className="space-y-4">
        <button type="button" onClick={() => onPick(null)} className="fx-lift flex w-full items-center gap-3 rounded-lg border border-dashed border-border p-3 text-left hover:bg-surface-2">
          <FilePlus2 className="h-5 w-5 text-primary" aria-hidden /><span><span className="block font-semibold">Dispositif vierge</span>
            <span className="text-xs text-muted">Sans modèle : choisissez vous-même la famille de risque, les services et les missions.</span></span></button>
        {bar}
        {list.length === 0 ? <EmptyState title="Aucun modèle trouvé" /> : grouped(list).map((g) => (
          <section key={g.c}><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{CATEGORIES[g.c]}</h3>
            <ul className="grid gap-2 sm:grid-cols-2">{g.items.map((m) => (
              <li key={m.id}><button type="button" onClick={() => onPick(m)} className="fx-lift h-full w-full rounded-lg border border-border p-3 text-left hover:border-primary">
                <span className="flex items-center gap-2"><TypeBadge type={m.type} /><span className="font-semibold">{m.name}</span></span>
                <span className="mt-1 block text-xs text-muted">{m.subcategory ?? FAMILLES[m.famille].label} · {m.services.length} service(s) · {m.missions.length} mission(s)</span>
              </button></li>))}</ul>
          </section>))}
      </div>
    </Modal>
  );
}

/** Bibliothèque préfectorale des dispositifs préconfigurés. */
export function ModelesTab({ modeles, manage, onUse, reload }: { modeles: Modele[]; manage: boolean; onUse: (m: Modele) => void; reload: () => void }) {
  const toast = useToast();
  const [archived, setArchived] = useState(false);
  const { list, bar } = useFilter(modeles.filter((m) => m.active !== archived));
  const [view, setView] = useState<Modele | null>(null);
  const [edit, setEdit] = useState<{ m?: Modele; copy?: boolean } | null>(null);
  async function toggle(m: Modele) {
    const { error } = await supabase.rpc('crise_modele_set_active', { p_id: m.id, p_active: !m.active });
    if (error) toast('danger', errorMessage(error)); else { toast('success', m.active ? 'Modèle archivé' : 'Modèle réactivé'); reload(); }
  }
  return (
    <div className="space-y-4">
      <Alert tone="info">Modèles adaptés au jeu de rôle : ils facilitent la préparation mais ne reproduisent pas une procédure opérationnelle officielle. Chaque dispositif créé garde sa propre copie du modèle.</Alert>
      <Card title={archived ? 'Modèles archivés' : 'Bibliothèque des dispositifs préconfigurés'} icon={<BookOpen />}
        description={`${modeles.filter((m) => m.active).length} modèle(s) actif(s) dans ${Object.keys(CATEGORIES).length} catégories.`}
        actions={<>
          <Button size="sm" variant="ghost" onClick={() => setArchived((x) => !x)}>{archived ? 'Modèles actifs' : 'Archives'}</Button>
          {manage && <Button size="sm" onClick={() => setEdit({})}><Plus /> Nouveau modèle</Button>}
        </>}>
        <div className="space-y-5">
          {bar}
          {list.length === 0 ? <EmptyState title="Aucun modèle" /> : grouped(list).map((g) => (
            <section key={g.c}>
              <h3 className="mb-2 text-sm font-semibold">{CATEGORIES[g.c]} <span className="font-normal text-muted">({g.items.length})</span></h3>
              <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{g.items.map((m) => (
                <li key={m.id} className="flex flex-col rounded-lg border border-border p-3">
                  <button type="button" className="text-left" onClick={() => setView(m)}>
                    <span className="flex items-center gap-2"><TypeBadge type={m.type} /><span className="font-semibold hover:underline">{m.name}</span></span>
                    <span className="mt-1 block text-xs text-muted">{m.subcategory ?? '—'} · {FAMILLES[m.famille].label}</span>
                    <span className="mt-2 line-clamp-2 block text-sm">{m.description}</span>
                  </button>
                  <div className="mt-2 flex flex-wrap gap-1.5"><GravityBadge g={m.gravity} /><PriorityBadge p={m.priority} />
                    <Badge tone="neutral">{m.services.length} service(s)</Badge><Badge tone="neutral">{m.missions.length} mission(s)</Badge></div>
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-3">
                    {manage && m.active && <Button size="sm" onClick={() => onUse(m)}>Utiliser</Button>}
                    {manage && <Button size="sm" variant="ghost" onClick={() => setEdit({ m })} aria-label="Modifier"><Pencil /></Button>}
                    {manage && <Button size="sm" variant="ghost" onClick={() => setEdit({ m, copy: true })} aria-label="Dupliquer"><Copy /></Button>}
                    {manage && <Button size="sm" variant="ghost" onClick={() => void toggle(m)} aria-label={m.active ? 'Archiver' : 'Réactiver'}>{m.active ? <Archive /> : <RotateCcw />}</Button>}
                  </div>
                </li>))}</ul>
            </section>))}
        </div>
      </Card>
      {view && <ModeleView m={view} onClose={() => setView(null)} onUse={manage && view.active ? () => { setView(null); onUse(view); } : undefined} />}
      {edit && <ModeleEditor m={edit.m} copy={edit.copy} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}

function ModeleView({ m, onClose, onUse }: { m: Modele; onClose: () => void; onUse?: () => void }) {
  const spec = FAMILLES[m.famille].fields.map((f) => ({ f, v: riskValue(f, m.specific[f.key]) })).filter((x) => x.v);
  return (
    <Modal open size="lg" title={m.name} onClose={onClose} footer={onUse && <Button onClick={onUse}>Utiliser ce modèle</Button>}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5"><TypeBadge type={m.type} /><GravityBadge g={m.gravity} /><PriorityBadge p={m.priority} /><Badge tone="neutral">{m.code}</Badge></div>
        <dl className="grid gap-3 sm:grid-cols-2">
          <Info label="Catégorie">{CATEGORIES[m.category]}{m.subcategory ? ` · ${m.subcategory}` : ''}</Info>
          <Info label="Famille de risque">{FAMILLES[m.famille].label}</Info>
          <Info label="Nature de l’événement">{m.nature}</Info>
          <Info label="Version">{m.version} · mise à jour le {formatDateTime(m.updated_at)}{m.updated_by_name ? ` par ${m.updated_by_name}` : ''}</Info>
        </dl>
        <Info label="Description du scénario"><Prose text={m.description} /></Info>
        <Info label="Objectif du dispositif"><Prose text={m.objective} /></Info>
        <div className="grid gap-3 sm:grid-cols-2">
          <Info label="Conditions de déclenchement"><Prose text={m.trigger_conditions} /></Info>
          <Info label="Conditions de clôture"><Prose text={m.closure_conditions} /></Info>
        </div>
        <Info label="Consignes générales"><Prose text={m.consignes} /></Info>
        {spec.length > 0 && <Info label="Paramètres pré-remplis">{spec.map(({ f, v }) => `${f.label} : ${v}`).join(' · ')}</Info>}
        <section><h3 className="mb-2 text-sm font-semibold">Services recommandés</h3>
          <ul className="space-y-1.5">{m.services.map((s) => (
            <li key={s.key} className="text-sm"><span className="font-medium">{s.label}</span> <Badge tone="info">Recommandé</Badge>
              {s.instructions && <span className="block text-xs text-muted">{s.instructions}</span>}</li>))}</ul></section>
        <section><h3 className="mb-2 text-sm font-semibold">Missions préconfigurées</h3>
          <ul className="space-y-1.5">{m.missions.map((x, i) => (
            <li key={i} className="rounded-lg border border-border p-2 text-sm">
              <p className="flex flex-wrap items-center gap-1.5 font-medium">{x.title} <PriorityBadge p={x.priority} />{x.due_minutes ? <Badge tone="neutral">{delayLabel(x.due_minutes)}</Badge> : null}</p>
              <p className="text-xs text-muted">{m.services.find((s) => s.key === x.service)?.label}{x.description ? ` — ${x.description}` : ''}</p></li>))}</ul></section>
      </div>
    </Modal>
  );
}

type EditForm = Omit<Modele, 'id' | 'active' | 'builtin' | 'version' | 'updated_at' | 'updated_by_name'>;
const blank: EditForm = {
  code: '', name: '', category: 'secours', subcategory: '', famille: 'generique', type: 'ORSEC', description: '', objective: '', nature: '', gravity: 'moderee',
  priority: 'normale', trigger_conditions: '', closure_conditions: '', consignes: '', services: [], missions: [], specific: {},
};

function ModeleEditor({ m, copy, onClose, onSaved }: { m?: Modele; copy?: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<EditForm>(() => (m ? { ...m, code: copy ? '' : m.code, name: copy ? `${m.name} (copie)` : m.name } : blank));
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof EditForm>(k: K) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value as EditForm[K] }));
  const keys = useMemo(() => f.services.map((s) => s.key), [f.services]);
  const setSvc = (i: number, patch: Partial<ModeleService>) => setF((x) => ({ ...x, services: x.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  const setMis = (i: number, patch: Partial<ModeleMission>) => setF((x) => ({ ...x, missions: x.missions.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc('crise_modele_save', { p_id: m && !copy ? m.id : null, p: f });
    setBusy(false);
    if (error) toast('danger', errorMessage(error)); else { toast('success', 'Modèle enregistré'); onSaved(); onClose(); }
  }
  return (
    <Modal open size="lg" title={m && !copy ? `Modifier le modèle — ${m.name}` : 'Nouveau modèle'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={f.name.trim().length < 3} onClick={() => void save()}>Enregistrer le modèle</Button>
    </>}>
      <div className="space-y-4">
        {m && !copy && <p className="text-xs text-muted">Les dispositifs déjà créés à partir de ce modèle ne seront pas modifiés.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Nom du modèle" required value={f.name} onChange={set('name')} maxLength={120} />
          <TextField label="Code" value={f.code} onChange={set('code')} maxLength={40} hint="Laissez vide pour un code automatique." />
          <SelectField label="Catégorie" value={f.category} onChange={set('category')}>
            {(Object.keys(CATEGORIES) as Category[]).map((k) => <option key={k} value={k}>{CATEGORIES[k]}</option>)}</SelectField>
          <TextField label="Sous-catégorie" value={f.subcategory ?? ''} onChange={set('subcategory')} maxLength={80} />
          <SelectField label="Famille de risque" value={f.famille} onChange={set('famille')}>
            {(Object.keys(FAMILLES) as Famille[]).map((k) => <option key={k} value={k}>{FAMILLES[k].label}</option>)}</SelectField>
          <SelectField label="Type" value={f.type} onChange={set('type')}><option value="ORSEC">ORSEC</option><option value="NOVI">NOVI</option><option value="OPERATION">OPÉRATION (place nette, contrôles…)</option></SelectField>
          <SelectField label="Gravité par défaut" value={f.gravity} onChange={set('gravity')}>
            {(Object.keys(GRAVITY) as Gravity[]).map((k) => <option key={k} value={k}>{GRAVITY[k].label}</option>)}</SelectField>
          <SelectField label="Priorité par défaut" value={f.priority} onChange={set('priority')}>
            {(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}</SelectField>
          <div className="sm:col-span-2"><TextField label="Nature de l’événement" value={f.nature ?? ''} onChange={set('nature')} maxLength={200} /></div>
          <div className="sm:col-span-2"><TextArea label="Description du scénario" rows={3} value={f.description ?? ''} onChange={set('description')} maxLength={6000} /></div>
          <div className="sm:col-span-2"><TextArea label="Objectif du dispositif" rows={2} value={f.objective ?? ''} onChange={set('objective')} maxLength={3000} /></div>
          <TextArea label="Conditions de déclenchement" rows={2} value={f.trigger_conditions ?? ''} onChange={set('trigger_conditions')} maxLength={3000} />
          <TextArea label="Conditions de clôture" rows={2} value={f.closure_conditions ?? ''} onChange={set('closure_conditions')} maxLength={3000} />
          <div className="sm:col-span-2"><TextArea label="Consignes générales" rows={4} value={f.consignes ?? ''} onChange={set('consignes')} maxLength={20000} /></div>
        </div>
        <fieldset className="space-y-3 rounded-lg border border-border p-3"><legend className="px-1 text-sm font-semibold">Paramètres pré-remplis ({FAMILLES[f.famille].label})</legend>
          <RiskFields famille={f.famille} value={f.specific} onChange={(specific) => setF((x) => ({ ...x, specific }))} /></fieldset>
        <fieldset className="space-y-3 rounded-lg border border-border p-3"><legend className="px-1 text-sm font-semibold">Services recommandés</legend>
          {f.services.map((s, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[1fr_1fr_auto]">
              <TextField label="Service" value={s.label} onChange={(e) => setSvc(i, { label: e.target.value })} maxLength={120} />
              <TextField label="Mots-clés pour le retrouver" value={s.match.join(', ')} hint="Séparés par des virgules ; comparés au nom des comptes de service."
                onChange={(e) => setSvc(i, { match: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
              <div className="flex items-end gap-2 pb-1">
                <Button type="button" size="sm" variant="ghost" aria-label="Retirer le service" disabled={f.missions.some((x) => x.service === s.key)}
                  onClick={() => setF((x) => ({ ...x, services: x.services.filter((_, j) => j !== i) }))}><Trash2 /></Button>
              </div>
              <div className="sm:col-span-3"><TextArea label="Consignes particulières" rows={2} value={s.instructions ?? ''} onChange={(e) => setSvc(i, { instructions: e.target.value })} maxLength={4000} /></div>
            </div>))}
          <Button type="button" size="sm" variant="secondary" onClick={() => setF((x) => ({ ...x, services: [...x.services, {
            key: `s${Date.now().toString(36)}`, label: '', match: [], required: false, instructions: '' }] }))}><Plus /> Ajouter un service</Button>
        </fieldset>
        <fieldset className="space-y-3 rounded-lg border border-border p-3"><legend className="px-1 text-sm font-semibold">Missions préconfigurées</legend>
          {f.missions.map((x, i) => (
            <div key={i} className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-2">
              <TextField label="Titre" value={x.title} onChange={(e) => setMis(i, { title: e.target.value })} maxLength={160} />
              <SelectField label="Service destinataire" value={x.service} onChange={(e) => setMis(i, { service: e.target.value })}>
                {f.services.map((s) => <option key={s.key} value={s.key}>{s.label || s.key}</option>)}</SelectField>
              <SelectField label="Priorité" value={x.priority} onChange={(e) => setMis(i, { priority: e.target.value as Priority })}>
                {(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}</SelectField>
              <TextField label="Échéance (minutes après activation)" inputMode="numeric" value={x.due_minutes?.toString() ?? ''}
                onChange={(e) => setMis(i, { due_minutes: Number(e.target.value.replace(/\D/g, '').slice(0, 5)) || null })} />
              <TextField label="Responsable éventuel" value={x.responsible ?? ''} onChange={(e) => setMis(i, { responsible: e.target.value })} maxLength={160} />
              <div className="flex items-end justify-end"><Button type="button" size="sm" variant="ghost" onClick={() => setF((y) => ({ ...y, missions: y.missions.filter((_, j) => j !== i) }))}><Trash2 /> Retirer</Button></div>
              <div className="sm:col-span-2"><TextArea label="Description" rows={2} value={x.description ?? ''} onChange={(e) => setMis(i, { description: e.target.value })} maxLength={6000} /></div>
            </div>))}
          <Button type="button" size="sm" variant="secondary" disabled={keys.length === 0} onClick={() => setF((x) => ({ ...x, missions: [...x.missions, {
            title: '', description: '', service: keys[0] ?? '', priority: 'normale', responsible: '', due_minutes: null }] }))}><Plus /> Ajouter une mission</Button>
          {keys.length === 0 && <p className="text-xs text-muted">Ajoutez d’abord un service.</p>}
        </fieldset>
      </div>
    </Modal>
  );
}
