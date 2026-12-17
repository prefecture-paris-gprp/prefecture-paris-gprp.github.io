import { useState } from 'react';
import { Send } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { AttachPicker, PendingFiles, uploadAttachments } from '@/components/ui/Attachments';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { BESOINS, DOMAINES, EVENT_TYPES, KINDS, localToIso, ORGANISATEURS, type DemarcheKind } from './api';

type V = Record<string, string>;
const BLANK: Record<DemarcheKind, V> = {
  association: { nom: '', domaine: '', objet: '', siege: '', membres: '', fondateurs: '', tresorier: '', secretaire: '', cotisation: '', activites: '', contact: '' },
  evenement: { titre: '', type: '', debut: '', fin: '', lieu: '', participants: '', organisateur: 'particulier', structure: '', description: '', securite: '', contact: '' },
  suggestion: { titre: '', type: '', description: '', periode: '', lieu: '', public: '' },
};

/** Formulaire d'une démarche ; le serveur contrôle à nouveau chaque champ. */
export function DemarcheForm({ kind, onCancel, onDone }: { kind: DemarcheKind; onCancel: () => void; onDone: (id: string) => Promise<void> | void }) {
  const toast = useToast();
  const { companies, associations } = useAuth();
  const [v, setV] = useState<V>(BLANK[kind]);
  const [besoins, setBesoins] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const f = (k: string) => ({ value: v[k] ?? '', onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const len = (k: string) => (v[k] ?? '').trim().length;
  const num = (k: string) => !v[k] || /^\d+$/.test(v[k]!.trim());
  const start = v.debut ? new Date(v.debut).getTime() : NaN;
  const end = v.fin ? new Date(v.fin).getTime() : NaN;
  const ok = kind === 'association'
    ? len('nom') >= 2 && !!v.domaine && len('objet') >= 20 && len('siege') >= 3 && !!v.membres && num('membres') && Number(v.membres) >= 2
      && num('cotisation') && len('activites') >= 30
    : kind === 'evenement'
      ? len('titre') >= 3 && !!v.type && start > Date.now() && end > start && len('lieu') >= 3 && !!v.participants && num('participants')
        && (v.organisateur === 'particulier' || len('structure') >= 2) && len('description') >= 20
      : len('titre') >= 3 && !!v.type && len('description') >= 20;
  const structures = v.organisateur === 'entreprise' ? companies.map((c) => c.name) : v.organisateur === 'association' ? associations.map((a) => a.name) : [];
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const att = await uploadAttachments(files);
      const data: Record<string, unknown> = { ...v };
      if (kind === 'evenement') { data.debut = localToIso(v.debut!); data.fin = localToIso(v.fin!); data.besoins = besoins; }
      const id = unwrap(await supabase.rpc('demarche_submit', { p_kind: kind, p_data: data, p_attachments: att.length ? att : null })) as string;
      toast('success', 'Démarche déposée');
      await onDone(id);
    } catch (e) { setErr(errorMessage(e)); setBusy(false); }
  };
  const counter = (k: string, min: number) => (len(k) > 0 && len(k) < min ? `${min} caractères au moins (${len(k)})` : null);
  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-4 shadow-sm sm:p-6">
      <div className="flex items-start justify-between gap-2">
        <div><h2 className="text-lg font-semibold">{KINDS[kind].label}</h2><p className="text-sm text-muted">{KINDS[kind].text}</p></div>
        <Button size="sm" variant="ghost" onClick={onCancel}>Fermer</Button>
      </div>
      {kind === 'association' && (<>
        <TextField label="Nom de l’association" required maxLength={120} {...f('nom')} />
        <SelectField label="Domaine" required {...f('domaine')}><option value="">Choisir…</option>
          {Object.entries(DOMAINES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
        <TextArea label="Objet de l’association" required rows={3} maxLength={2000} {...f('objet')} error={counter('objet', 20)}
          hint="Le but de l’association, tel qu’il figurera dans ses statuts." />
        <TextField label="Siège" required maxLength={200} placeholder="Adresse du siège" {...f('siege')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Nombre de membres fondateurs" required inputMode="numeric" maxLength={4} {...f('membres')}
            error={!num('membres') ? 'Nombre entier' : v.membres && Number(v.membres) < 2 ? 'Deux au moins' : null} />
          <TextField label="Cotisation annuelle prévue (€)" inputMode="numeric" maxLength={10} {...f('cotisation')} error={num('cotisation') ? null : 'Montant entier'} />
        </div>
        <TextArea label="Membres fondateurs (facultatif)" rows={2} maxLength={1000} placeholder="Noms des membres fondateurs" {...f('fondateurs')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Trésorier pressenti (facultatif)" maxLength={120} {...f('tresorier')} />
          <TextField label="Secrétaire pressenti (facultatif)" maxLength={120} {...f('secretaire')} />
        </div>
        <p className="text-xs text-muted">Vous serez le président de l’association ; vous désignerez ensuite vous-même votre bureau dans l’espace de l’association.</p>
        <TextArea label="Activités prévues" required rows={5} maxLength={4000} {...f('activites')} error={counter('activites', 30)}
          hint="Événements, rencontres, actions, public concerné…" />
        <TextField label="Moyen de contact en jeu (facultatif)" maxLength={120} placeholder="Numéro de téléphone du jeu…" {...f('contact')} />
      </>)}
      {kind === 'evenement' && (<>
        <TextField label="Nom de l’événement" required maxLength={120} {...f('titre')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Type d’événement" required {...f('type')}><option value="">Choisir…</option>
            {Object.entries(EVENT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
          <TextField label="Participants attendus" required inputMode="numeric" maxLength={6} {...f('participants')} error={num('participants') ? null : 'Nombre entier'} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Début" required type="datetime-local" {...f('debut')} error={v.debut && !(start > Date.now()) ? 'Date future attendue' : null} />
          <TextField label="Fin" required type="datetime-local" min={v.debut || undefined} {...f('fin')} error={v.fin && !(end > start) ? 'Après le début' : null} />
        </div>
        <TextField label="Lieu" required maxLength={200} placeholder="Adresse, parc, circuit…" {...f('lieu')} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="Organisé par" required {...f('organisateur')}>{Object.entries(ORGANISATEURS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
          {v.organisateur !== 'particulier' && <TextField label={v.organisateur === 'entreprise' ? 'Nom de l’entreprise' : 'Nom de l’association'} required maxLength={120}
            list="dm-structures" {...f('structure')} />}
          <datalist id="dm-structures">{structures.map((n) => <option key={n} value={n} />)}</datalist>
        </div>
        <TextArea label="Description" required rows={5} maxLength={4000} {...f('description')} error={counter('description', 20)}
          hint="Programme, déroulé, public, horaires…" />
        <TextArea label="Mesures de sécurité prévues (facultatif)" rows={3} maxLength={2000} {...f('securite')} />
        <fieldset>
          <legend className="field-label">Besoins auprès de la Préfecture</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">{Object.entries(BESOINS).map(([k, l]) => (
            <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={besoins.includes(k)}
              onChange={(e) => setBesoins(e.target.checked ? [...besoins, k] : besoins.filter((b) => b !== k))} />{l}</label>))}</div>
        </fieldset>
        <TextField label="Moyen de contact en jeu (facultatif)" maxLength={120} {...f('contact')} />
      </>)}
      {kind === 'suggestion' && (<>
        <TextField label="Votre idée d’événement" required maxLength={120} placeholder="Ex. : course de caisses à savon" {...f('titre')} />
        <SelectField label="Type d’événement" required {...f('type')}><option value="">Choisir…</option>
          {Object.entries(EVENT_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</SelectField>
        <TextArea label="Description" required rows={5} maxLength={4000} {...f('description')} error={counter('description', 20)} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Période souhaitée (facultatif)" maxLength={120} placeholder="Ex. : un samedi soir, cet été…" {...f('periode')} />
          <TextField label="Lieu suggéré (facultatif)" maxLength={200} {...f('lieu')} />
        </div>
        <TextField label="Public visé (facultatif)" maxLength={200} {...f('public')} />
      </>)}
      <div className="space-y-2">
        <p className="field-label">Pièces jointes (facultatif)</p>
        <AttachPicker files={files} onChange={setFiles} disabled={busy} /><PendingFiles files={files} onChange={setFiles} />
      </div>
      {err && <p className="field-error">{err}</p>}
      <p className="text-xs text-muted">Ne transmettez jamais d’information personnelle réelle. Vous serez notifié de chaque réponse de la Préfecture.</p>
      <Button loading={busy} disabled={!ok} onClick={() => void submit()}><Send /> Déposer la demande</Button>
    </div>
  );
}
