import { useMemo, useState, type ReactNode } from 'react';
import { MapPin, Plus, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import {
  CATEGORIES, CONFIRMATION, GRAVITY, LEVELS, PRIORITY, delayLabel, groupAccounts, matchAccounts, type Alerte, type Category, type CrisisLevel, type Dispositif, type Famille,
  type Gravity, type Modele, type ModeleMission, type Priority, type Zone,
} from './api';
import { FAMILLES, type RiskField } from './risk';
import { isoToLocal, localToIso } from './components';

export interface ServiceAccount { account_id: string; name: string }

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3 sm:p-4">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      {hint && <p className="-mt-1 text-xs text-muted">{hint}</p>}
      {children}
    </fieldset>
  );
}

/** Champs propres à la famille de risque : seul ce bloc change d'un dispositif à l'autre. */
export function RiskFields({ famille, value, onChange }: { famille: Famille; value: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  const fields = FAMILLES[famille]?.fields ?? [];
  if (fields.length === 0) return <p className="text-sm text-muted">Aucun paramètre spécifique pour cette famille.</p>;
  const set = (f: RiskField) => (e: { target: { value: string } }) => onChange({ ...value, [f.key]: e.target.value });
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {fields.map((f) => {
        const v = value[f.key] ?? '';
        const el = f.kind === 'select'
          ? <SelectField label={f.label} value={v} onChange={set(f)}><option value="">—</option>{f.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
          : f.kind === 'textarea' ? <TextArea label={f.label} rows={2} value={v} onChange={set(f)} maxLength={4000} />
            : <TextField label={f.label} type={f.kind === 'date' ? 'date' : 'text'} inputMode={f.kind === 'number' ? 'numeric' : undefined} value={v} onChange={set(f)} maxLength={f.kind === 'number' ? 9 : 400} />;
        return <div key={f.key} className={f.wide ? 'sm:col-span-2' : ''}>{el}</div>;
      })}
    </div>
  );
}

function ZonesEditor({ zones, onChange }: { zones: Zone[]; onChange: (z: Zone[]) => void }) {
  const set = (i: number, k: keyof Zone) => (e: { target: { value: string } }) => onChange(zones.map((z, j) => (j === i ? { ...z, [k]: e.target.value } : z)));
  return (
    <div className="space-y-3">
      {zones.map((z, i) => (
        <div key={i} className="rounded-lg border border-border p-3">
          <div className="mb-2 flex items-center justify-between"><p className="flex items-center gap-1.5 text-sm font-semibold"><MapPin className="h-4 w-4 text-muted" aria-hidden /> Zone {i + 1}</p>
            <Button type="button" size="sm" variant="ghost" aria-label="Retirer cette zone" onClick={() => onChange(zones.filter((_, j) => j !== i))}><Trash2 /></Button></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Lieu de l’événement" value={z.lieu ?? ''} onChange={set(i, 'lieu')} maxLength={300} />
            <TextField label="Adresse ou secteur" value={z.adresse ?? ''} onChange={set(i, 'adresse')} maxLength={300} />
            <TextField label="Zone géographique" value={z.secteur ?? ''} onChange={set(i, 'secteur')} maxLength={300} />
            <TextField label="Population potentiellement concernée" value={z.population ?? ''} onChange={set(i, 'population')} maxLength={300} />
            <div className="sm:col-span-2"><TextArea label="Établissements ou infrastructures concernés" rows={2} value={z.infrastructures ?? ''} onChange={set(i, 'infrastructures')} maxLength={1000} /></div>
          </div>
        </div>))}
      {zones.length < 20 && <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...zones, {}])}><Plus /> Ajouter une zone</Button>}
    </div>
  );
}

type Form = {
  name: string; type: string; ref: string; level: CrisisLevel; planned_at: string; authority: string; category: Category | ''; subcategory: string; famille: Famille;
  description: string; objective: string; nature: string; gravity: Gravity | ''; priority: Priority | ''; trigger_conditions: string; closure_conditions: string;
  reason: string; situation: string; zone: string; consignes: string; observations: string; zones: Zone[]; alert: Alerte; specific: Record<string, string>;
};

function initial(d?: Dispositif, m?: Modele): Form {
  const src = d ?? m;
  return {
    name: d?.name ?? m?.name ?? '', type: src?.type ?? 'ORSEC', ref: d?.ref ?? '', level: d?.level ?? 'veille', planned_at: isoToLocal(d?.planned_at),
    authority: d?.authority ?? 'Préfecture de police', category: src?.category ?? '', subcategory: src?.subcategory ?? '', famille: src?.famille ?? 'generique',
    description: src?.description ?? '', objective: src?.objective ?? '', nature: src?.nature ?? '', gravity: src?.gravity ?? '', priority: src?.priority ?? '',
    trigger_conditions: src?.trigger_conditions ?? '', closure_conditions: src?.closure_conditions ?? '', reason: d?.reason ?? '', situation: d?.situation ?? '',
    zone: d?.zone ?? '', consignes: src?.consignes ?? '', observations: d?.observations ?? '', zones: d?.zones?.length ? d.zones : [{}],
    alert: { ...(d?.alert ?? {}), signale_at: isoToLocal(d?.alert?.signale_at) }, specific: { ...(src?.specific ?? {}) },
  };
}

/**
 * Création (vierge ou depuis un modèle) et modification d'un dispositif. Un
 * seul formulaire : seuls les paramètres spécifiques changent selon le risque.
 */
export function DispositifModal({ d, modele, accounts = [], onClose, onSaved }: {
  d?: Dispositif; modele?: Modele; accounts?: ServiceAccount[]; onClose: () => void; onSaved: (id: string) => void;
}) {
  const toast = useToast();
  const [f, setF] = useState<Form>(() => initial(d, modele));
  const [busy, setBusy] = useState(false);
  // Services : une seule liste par catégorie ; ceux que le modèle suggère sont pré-cochés.
  const suggested = useMemo(() => new Map(accounts.map((a) => [a.account_id, (modele?.services ?? []).filter((s) => matchAccounts(s, [a]).length > 0)])), [accounts, modele]);
  const [sel, setSel] = useState<Set<string>>(() => new Set(accounts.filter((a) => (suggested.get(a.account_id)?.length ?? 0) > 0).map((a) => a.account_id)));
  // Comptes retenus pour chaque service suggéré (missions et consignes du modèle).
  const picks = useMemo(() => Object.fromEntries((modele?.services ?? []).map((s) => [s.key,
    accounts.filter((a) => sel.has(a.account_id) && suggested.get(a.account_id)?.some((x) => x.key === s.key)).map((a) => a.account_id)])) as Record<string, string[]>,
  [modele, accounts, sel, suggested]);
  const [missions, setMissions] = useState<(ModeleMission & { keep: boolean })[]>(() => (modele?.missions ?? []).map((m) => ({ ...m, keep: true })));
  const set = <K extends keyof Form>(k: K) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value as Form[K] }));
  const setAlert = (k: keyof Alerte) => (e: { target: { value: string } }) => setF((x) => ({ ...x, alert: { ...x.alert, [k]: e.target.value } }));
  const lockedFamily = !!modele;

  async function save() {
    setBusy(true);
    const alert = { ...f.alert, signale_at: f.alert.signale_at ? localToIso(f.alert.signale_at) : '' };
    const p = { ...f, planned_at: localToIso(f.planned_at), alert, zones: f.zones.filter((z) => Object.values(z).some((v) => v?.trim())) };
    const res = modele
      ? await supabase.rpc('crise_dispositif_from_modele', {
        p_modele: modele.id, p,
        p_services: [...sel].flatMap((account_id) => {
          const keys = (suggested.get(account_id) ?? []).map((x) => x.key);
          return (keys.length ? keys : ['']).map((key) => ({ key, account_id }));
        }),
        p_missions: missions.filter((m) => m.keep).map(({ keep: _keep, ...m }) => m),
      })
      : await supabase.rpc('crise_dispositif_save', { p_id: d?.id ?? null, p });
    setBusy(false);
    if (res.error) toast('danger', errorMessage(res.error));
    else { toast('success', d ? 'Dispositif modifié' : 'Dispositif créé en préparation'); onSaved(res.data as string); onClose(); }
  }

  return (
    <Modal open size="lg" title={d ? 'Modifier le dispositif' : modele ? `Nouveau dispositif — ${modele.name}` : 'Nouveau dispositif vierge'} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>Annuler</Button>
      <Button loading={busy} disabled={f.name.trim().length < 3} onClick={() => void save()}>{d ? 'Enregistrer' : 'Créer le dispositif'}</Button>
    </>}>
      <div className="space-y-4">
        {modele && <p className="rounded-lg bg-surface-2 p-3 text-xs text-muted">Les informations sont pré-remplies depuis le modèle (version {modele.version}). Le dispositif en garde une copie indépendante : tout reste modifiable, et une modification ultérieure du modèle ne le changera pas.</p>}
        <Section title="Informations générales">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><TextField label="Nom du dispositif" required value={f.name} onChange={set('name')} maxLength={120} /></div>
            <SelectField label="Type de dispositif" required value={f.type} onChange={set('type')}><option value="ORSEC">ORSEC</option><option value="NOVI">NOVI</option><option value="OPERATION">OPÉRATION (place nette, contrôles…)</option></SelectField>
            <TextField label="Numéro de référence" value={f.ref} onChange={set('ref')} maxLength={40} hint={d ? undefined : 'Laissez vide pour une référence automatique.'} />
            <SelectField label="Catégorie" value={f.category} onChange={set('category')} disabled={lockedFamily}>
              <option value="">—</option>{(Object.keys(CATEGORIES) as Category[]).map((k) => <option key={k} value={k}>{CATEGORIES[k]}</option>)}
            </SelectField>
            <TextField label="Sous-catégorie" value={f.subcategory} onChange={set('subcategory')} maxLength={80} />
            <SelectField label="Famille de risque" value={f.famille} onChange={set('famille')} disabled={lockedFamily} hint="Détermine les paramètres spécifiques affichés plus bas.">
              {(Object.keys(FAMILLES) as Famille[]).map((k) => <option key={k} value={k}>{FAMILLES[k].label}</option>)}
            </SelectField>
            <TextField label="Nature de l’événement" value={f.nature} onChange={set('nature')} maxLength={200} />
            <SelectField label="Niveau de gravité (RP)" value={f.gravity} onChange={set('gravity')}>
              <option value="">—</option>{(Object.keys(GRAVITY) as Gravity[]).map((k) => <option key={k} value={k}>{GRAVITY[k].label}</option>)}
            </SelectField>
            <SelectField label="Niveau de priorité" value={f.priority} onChange={set('priority')}>
              <option value="">—</option>{(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}
            </SelectField>
            <SelectField label="Niveau de mobilisation" value={f.level} onChange={set('level')} hint="État de gestion interne au site.">
              {(Object.keys(LEVELS) as CrisisLevel[]).map((k) => <option key={k} value={k}>{LEVELS[k].label}</option>)}
            </SelectField>
            <TextField label="Activation prévue (date et heure)" type="datetime-local" value={f.planned_at} onChange={set('planned_at')} />
            <div className="sm:col-span-2"><TextField label="Autorité responsable" value={f.authority} onChange={set('authority')} maxLength={160} /></div>
            <div className="sm:col-span-2"><TextArea label="Description du scénario" rows={3} value={f.description} onChange={set('description')} maxLength={6000} /></div>
            <div className="sm:col-span-2"><TextArea label="Objectif du dispositif" rows={2} value={f.objective} onChange={set('objective')} maxLength={3000} /></div>
            <TextArea label="Conditions de déclenchement" rows={2} value={f.trigger_conditions} onChange={set('trigger_conditions')} maxLength={3000} />
            <TextArea label="Conditions de clôture" rows={2} value={f.closure_conditions} onChange={set('closure_conditions')} maxLength={3000} />
          </div>
        </Section>
        <Section title="Localisation" hint="Une ou plusieurs zones ; tous les champs sont facultatifs.">
          <TextField label="Zone géographique d’ensemble" value={f.zone} onChange={set('zone')} maxLength={500} />
          <ZonesEditor zones={f.zones} onChange={(zones) => setF((x) => ({ ...x, zones }))} />
        </Section>
        <Section title="Déclenchement">
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Origine de l’alerte" value={f.alert.origine ?? ''} onChange={setAlert('origine')} maxLength={300} />
            <TextField label="Date et heure du signalement" type="datetime-local" value={f.alert.signale_at ?? ''}
              onChange={setAlert('signale_at')} />
            <TextField label="Service ayant transmis l’information" value={f.alert.service ?? ''} onChange={setAlert('service')} maxLength={300} />
            <TextField label="Auteur du signalement" value={f.alert.auteur ?? ''} onChange={setAlert('auteur')} maxLength={300} />
            <SelectField label="Situation" value={f.alert.confirmation ?? ''} onChange={setAlert('confirmation')}>
              <option value="">—</option>{Object.entries(CONFIRMATION).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </SelectField>
            <div className="sm:col-span-2"><TextArea label="Nature des informations disponibles" rows={2} value={f.alert.infos ?? ''} onChange={setAlert('infos')} maxLength={3000} /></div>
            <div className="sm:col-span-2"><TextArea label="Motif du déclenchement" rows={2} value={f.reason} onChange={set('reason')} maxLength={2000} /></div>
          </div>
        </Section>
        <Section title={`Paramètres spécifiques — ${FAMILLES[f.famille].label}`} hint="Champs propres à ce type de risque ; ils peuvent rester vides.">
          <RiskFields famille={f.famille} value={f.specific} onChange={(specific) => setF((x) => ({ ...x, specific }))} />
        </Section>
        {modele && <Section title="Services mobilisés" hint="Cochez les services à mobiliser ; ceux recommandés par le modèle sont pré-cochés, aucun n’est obligatoire. Les représentants sont repris automatiquement de leur fiche de préparation.">
          {accounts.length === 0 ? <p className="text-xs text-muted">Aucun compte de service actif.</p> : (
            <div className="space-y-3">{groupAccounts(accounts).map((g) => (
              <div key={g.label} className="rounded-lg border border-border p-3">
                <p className="mb-1.5 text-sm font-semibold">{g.label}</p>
                <ul className="space-y-1.5">{g.items.map((a) => {
                  const sug = suggested.get(a.account_id) ?? [];
                  return (
                    <li key={a.account_id}>
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input type="checkbox" className="mt-1" checked={sel.has(a.account_id)} onChange={(e) => setSel((x) => {
                          const n = new Set(x); if (e.target.checked) n.add(a.account_id); else n.delete(a.account_id); return n;
                        })} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">{a.name}
                            {sug.length > 0 && <Badge tone="info">Recommandé</Badge>}</span>
                          {sug.length > 0 && <span className="block text-xs text-muted">{sug.map((x) => x.label).join(' · ')}{sug.some((x) => x.instructions) ? ` — ${sug.map((x) => x.instructions).filter(Boolean).join(' ')}` : ''}</span>}
                        </span>
                      </label>
                    </li>);
                })}</ul>
              </div>))}</div>)}
        </Section>}
        {modele && <Section title="Missions préconfigurées" hint="Décochez les missions inutiles ; elles restent modifiables dans le dispositif jusqu’à l’activation et au-delà.">
          <ul className="space-y-2">{missions.map((m, i) => {
            const svc = modele.services.find((s) => s.key === m.service);
            const none = !(picks[m.service]?.length);
            const upd = (patch: Partial<ModeleMission & { keep: boolean }>) => setMissions((x) => x.map((y, j) => (j === i ? { ...y, ...patch } : y)));
            return (
              <li key={i} className={`rounded-lg border p-3 ${m.keep && !none ? 'border-border' : 'border-dashed border-border opacity-60'}`}>
                <div className="flex items-start gap-2">
                  <input type="checkbox" className="mt-2.5" checked={m.keep} aria-label="Conserver la mission" onChange={(e) => upd({ keep: e.target.checked })} />
                  <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_150px]">
                    <TextField label={`Mission — ${svc?.label ?? m.service}`} value={m.title} onChange={(e) => upd({ title: e.target.value })} maxLength={160} />
                    <SelectField label="Priorité" value={m.priority} onChange={(e) => upd({ priority: e.target.value as Priority })}>
                      {(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label.replace('Priorité ', '')}</option>)}
                    </SelectField>
                    {m.description && <p className="text-xs text-muted sm:col-span-2">{m.description}{m.due_minutes ? ` · Échéance ${delayLabel(m.due_minutes)}` : ''}</p>}
                    {none && <p className="text-xs text-warning sm:col-span-2">Aucun compte retenu pour ce service : la mission ne sera pas créée.</p>}
                  </div>
                </div>
              </li>);
          })}</ul>
        </Section>}
        <Section title="Consignes et observations">
          <TextArea label="Consignes générales (tous les services engagés)" rows={6} value={f.consignes} onChange={set('consignes')} maxLength={20000}
            hint="Objet de la mobilisation, organisation générale, communication, consignes administratives…" />
          <TextArea label="Description de la situation" rows={3} value={f.situation} onChange={set('situation')} maxLength={8000} />
          <TextArea label="Observations générales" rows={2} value={f.observations} onChange={set('observations')} maxLength={4000} />
        </Section>
        {!d && <p className="text-xs text-muted">Le dispositif est créé « en préparation » : les services ne le voient qu’après l’activation.</p>}
      </div>
    </Modal>
  );
}
