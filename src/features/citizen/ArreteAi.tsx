import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Save, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { unwrap } from '@/lib/useQuery';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { TextArea, TextField } from '@/components/ui/Field';
import { Alert } from '@/components/ui/Feedback';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import type { Draft } from '@shared/arreteAi.ts';

export type { Draft };
interface Settings { context: string; used: number; limit: number }

/** Message d'erreur renvoyé par l'Edge Function (corps JSON { error }). */
async function invokeError(error: unknown): Promise<string> {
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === 'function') {
    const b = await ctx.json().catch(() => null) as { error?: string } | null;
    if (b?.error) return b.error;
  }
  return errorMessage(error);
}

/** Rédaction d'un arrêté par Gemini : thème + demande (+ brouillon actuel) → brouillon structuré. */
export function ArreteAiModal({ current, onApply, onClose }: {
  current: { portant: string; visas: string; dispositif: string };
  onApply: (d: Draft) => void; onClose: () => void;
}) {
  const toast = useToast();
  const hasDraft = !!(current.visas.trim() || current.dispositif.trim());
  const [theme, setTheme] = useState(current.portant);
  const [demande, setDemande] = useState('');
  const [fromDraft, setFromDraft] = useState(hasDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [ctxOpen, setCtxOpen] = useState(false);
  const [ctx, setCtx] = useState('');
  const [savingCtx, setSavingCtx] = useState(false);

  useEffect(() => {
    supabase.rpc('arrete_ai_settings').then(({ data }) => {
      if (data) { setSettings(data as Settings); setCtx((data as Settings).context); }
    }, () => undefined);
  }, []);

  const run = async () => {
    setBusy(true); setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke('arrete-ai', { body: {
        theme, demande, brouillon: fromDraft ? current : null } });
      if (err) throw new Error(await invokeError(err));
      const draft = (data as { draft?: Draft }).draft;
      if (!draft) throw new Error('Réponse vide');
      onApply(draft);
      toast('success', 'Brouillon rédigé : relisez-le avant de publier');
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  const saveCtx = async () => {
    setSavingCtx(true);
    try { unwrap(await supabase.rpc('arrete_ai_set_context', { p_context: ctx })); toast('success', 'Contexte enregistré'); }
    catch (e) { toast('danger', errorMessage(e)); }
    setSavingCtx(false);
  };

  return (
    <Modal open size="lg" title="Rédiger avec l’IA (Gemini)" onClose={() => !busy && onClose()} footer={<>
      <Button variant="secondary" onClick={onClose} disabled={busy}>Annuler</Button>
      <Button loading={busy} disabled={!theme.trim() && !demande.trim()} onClick={() => void run()}><Sparkles /> {busy ? 'Rédaction…' : 'Rédiger'}</Button>
    </>}>
      <TextField label="Thème / titre" maxLength={300} value={theme} onChange={(e) => setTheme(e.target.value)}
        placeholder="Interdiction des feux d’artifice pour le Nouvel An" />
      <TextArea label="Ce que vous voulez" rows={7} maxLength={4000} value={demande} onChange={(e) => setDemande(e.target.value)}
        placeholder={'Ex. : du 31 décembre 18 h au 1er janvier 8 h, tout Paris ; interdire vente, transport et usage de mortiers et pétards ; dérogation pour les spectacles autorisés ; rappeler les sanctions.'}
        hint="Mesures, lieux, dates, personnes concernées, dérogations, ton… Plus c’est précis, meilleur est le résultat." />
      {hasDraft && <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={fromDraft} onChange={(e) => setFromDraft(e.target.checked)} />
        <span>Partir du brouillon actuel (l’IA le reprend et applique votre demande)</span>
      </label>}
      <p className="text-xs text-muted">Le résultat remplace l’objet, les visas et le dispositif dans l’éditeur (vous pourrez annuler). Rien n’est publié : relisez avant de publier.
        {settings && <> Utilisé {settings.used}/{settings.limit} cette heure.</>}</p>
      <div className="rounded-lg border border-border">
        <button type="button" className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-sm font-medium" onClick={() => setCtxOpen(!ctxOpen)}>
          {ctxOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />} Contexte de rédaction (commun à tous les rédacteurs)
        </button>
        {ctxOpen && <div className="space-y-2 border-t border-border p-3">
          <TextArea label="Ce que l’IA doit savoir" rows={9} maxLength={8000} value={ctx} onChange={(e) => setCtx(e.target.value)}
            hint="Univers RP, institutions, signataires, lieux, événements en cours, habitudes de rédaction. L’IA voit aussi les deux derniers arrêtés publiés." />
          <p className="text-xs text-muted">Toujours appliqué en plus (fixe) : Préfecture de police de Paris, aucune mairie (le Préfet de police exerce tous les pouvoirs de police), jeu de rôle où tout est possible, références à de vrais articles de loi uniquement.</p>
          <Button size="sm" variant="secondary" loading={savingCtx} disabled={!settings || ctx === settings.context} onClick={() => void saveCtx().then(() => setSettings((s) => (s ? { ...s, context: ctx } : s)))}><Save /> Enregistrer le contexte</Button>
        </div>}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </Modal>
  );
}
