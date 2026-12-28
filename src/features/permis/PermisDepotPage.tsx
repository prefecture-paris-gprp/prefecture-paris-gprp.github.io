import { useState } from 'react';
import { Camera, Mailbox, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Alert, Badge } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField, TextArea, TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { PermisPhoto, uploadPermisPhoto } from './PermisPage';
import { DEPOT_MOTIFS, ETATS, INFRACTIONS, dansLaBoite, etat, type DepotMotif, type Infraction, type Retention } from './model';

const EMPTY = { motif: '' as DepotMotif | '', holder_name: '', permit_number: '', place: '', service: '', infraction: 'autre' as Infraction, facts: '' };

/** Déclaration d'un permis déposé dans la boîte aux lettres de la Préfecture (rôles Discord autorisés). */
export function PermisDepotPage() {
  const { permisDepot } = useAuth();
  const toast = useToast();
  const [f, setF] = useState(EMPTY);
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const q = useQuery(async () => unwrap(await supabase.from('permis_retentions').select('*').eq('origin', 'boite').order('created_at', { ascending: false }).limit(200)) as Retention[], []);
  if (!permisDepot) return <Alert tone="danger" title="Accès refusé">La déclaration de dépôt est réservée aux rôles Discord autorisés par la Préfecture. Si vous venez d’obtenir le rôle, déconnectez-vous puis reconnectez-vous.</Alert>;
  const ok = !!f.motif && f.holder_name.trim().length >= 2 && (f.motif === 'trouve' || f.facts.trim().length >= 3);
  const submit = async () => {
    setBusy(true);
    try {
      const photo_path = photo ? await uploadPermisPhoto(photo) : null;
      unwrap(await supabase.rpc('permis_depot_create', { p: { ...f, photo_path } }));
      toast('success', 'Dépôt déclaré à la Préfecture'); setF(EMPTY); setPhoto(null); await q.reload();
    } catch (e) { toast('danger', errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader eyebrow="Permis de conduire" title="Déposer un permis" subtitle="Hors Préfecture, déposez le permis dans la boîte aux lettres puis déclarez-le ici." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Déclarer un dépôt dans la boîte aux lettres">
          <div className="space-y-3">
            <fieldset>
              <legend className="mb-1 text-sm font-medium">Motif du dépôt <span className="text-danger">*</span></legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(Object.keys(DEPOT_MOTIFS) as DepotMotif[]).map((m) => (
                  <label key={m} className={`flex cursor-pointer gap-2 rounded-lg border p-3 text-sm ${f.motif === m ? 'border-primary bg-primary-soft/40' : 'border-border'}`}>
                    <input type="radio" name="depot-motif" checked={f.motif === m} onChange={() => setF({ ...f, motif: m })} />
                    <span><span className="font-medium">{DEPOT_MOTIFS[m]}</span><br /><span className="text-xs text-muted">{m === 'trouve' ? 'Permis perdu, retrouvé sur la voie publique' : 'Permis retenu lors d’une intervention'}</span></span>
                  </label>))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField label="Nom inscrit sur le permis" required value={f.holder_name} onChange={(e) => setF({ ...f, holder_name: e.target.value })} maxLength={120} />
              <TextField label="N° de permis" value={f.permit_number} onChange={(e) => setF({ ...f, permit_number: e.target.value })} maxLength={40} />
              <TextField label={f.motif === 'trouve' ? 'Lieu où il a été trouvé' : 'Lieu'} value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} maxLength={200} />
              <TextField label="Votre service" value={f.service} onChange={(e) => setF({ ...f, service: e.target.value })} maxLength={120} placeholder="Ex. : Police nationale" />
            </div>
            {f.motif === 'retention' && <>
              <SelectField label="Infraction" value={f.infraction} onChange={(e) => setF({ ...f, infraction: e.target.value as Infraction })}>
                {Object.entries(INFRACTIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </SelectField>
              <TextArea label="Motif de la rétention" required rows={4} value={f.facts} onChange={(e) => setF({ ...f, facts: e.target.value })} maxLength={4000}
                hint="Pourquoi le permis a été retenu : faits, contrôle, mesures (alcoolémie, vitesse…)." />
            </>}
            {f.motif === 'trouve' && <TextArea label="Précisions (facultatif)" rows={2} value={f.facts} onChange={(e) => setF({ ...f, facts: e.target.value })} maxLength={4000} />}
            <div>
              {photo ? <div className="flex items-center gap-2 text-sm"><Camera className="h-4 w-4" /> {photo.name}
                <button type="button" className="text-danger" aria-label="Retirer la photo" onClick={() => setPhoto(null)}><Trash2 className="h-4 w-4" /></button></div>
                : <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-border px-3 py-2 text-sm font-medium hover:bg-surface-2">
                  <Camera className="h-4 w-4" /> Photo du permis (facultatif)
                  <input type="file" accept="image/*" className="sr-only" aria-label="Photo du permis" onChange={(e) => { setPhoto(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                </label>}
            </div>
            <div className="flex justify-end"><Button loading={busy} disabled={!ok} onClick={() => void submit()}><Mailbox /> J’ai déposé le permis dans la boîte</Button></div>
          </div>
        </Card>
        <Card title="Mes dépôts">
          <AsyncView state={q}>{(rows) => rows.length === 0 ? <p className="text-sm text-muted">Aucun dépôt déclaré.</p> : (
            <ul className="space-y-3">{rows.map((r) => {
              const e = etat(r);
              return (
                <li key={r.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2"><strong>{r.holder_name}</strong><Badge tone="neutral">{DEPOT_MOTIFS[r.depot_motif ?? 'retention']}</Badge>
                    {dansLaBoite(r) ? <Badge tone="warning">Dans la boîte</Badge> : r.status === 'en_attente' ? <Badge tone="info">Récupéré par la Préfecture</Badge> : <Badge tone={ETATS[e].tone} wrap>{ETATS[e].label}</Badge>}</div>
                  <p className="mt-1 text-xs text-muted">{r.ref} · déclaré le {formatDateTime(r.created_at)}{r.merged_ref && <> · rattaché au dossier {r.merged_ref} déjà enregistré par la Préfecture</>}</p>
                  {r.photo_path && <PermisPhoto path={r.photo_path} className="mt-2 h-20" />}
                </li>);
            })}</ul>)}</AsyncView>
        </Card>
      </div>
    </>
  );
}
