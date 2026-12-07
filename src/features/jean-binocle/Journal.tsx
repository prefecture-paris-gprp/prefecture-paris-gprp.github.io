// Journal d'enquête : mission, indices, documents, historique, réglages.
import { useState } from 'react';
import { CheckCircle2, Circle, FileText, Lock, MapPin, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useHunt } from './ctx';
import { Hints } from './Puzzle';
import { duration } from './api';

export const PAGE_NAMES: Record<string, string> = {
  '/': 'Tableau de bord', '/informations': 'Informations', '/calendrier': 'Calendrier', '/mes-bulletins': 'Mes bulletins de paie',
  '/reglement': 'Règlement intérieur', '/disponibilites': 'Mes disponibilités', '/organigramme': 'Organigramme', '/notifications': 'Notifications',
};
const TABS = [['mission', 'Mission'], ['indices', 'Indices'], ['documents', 'Documents'], ['historique', 'Historique'], ['options', 'Options']] as const;

export function Journal({ tab: initial }: { tab?: string }) {
  const h = useHunt();
  const [tab, setTab] = useState(initial ?? 'mission');
  return (
    <div>
      <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto">
        {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className="jb-tab" onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'mission' && <Mission />}
      {tab === 'indices' && <Indices />}
      {tab === 'documents' && <Documents />}
      {tab === 'historique' && (
        <ol className="space-y-1.5 text-sm">
          {[...(h.state.progress?.log ?? [])].reverse().map((e, i) => (
            <li key={i} className="flex gap-3"><span className="jb-mono shrink-0 text-xs text-[var(--jb-muted)]">{new Date(e.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</span><span>{e.x}</span></li>
          ))}
        </ol>
      )}
      {tab === 'options' && <Options />}
    </div>
  );
}

function Mission() {
  const h = useHunt();
  const p = h.state.progress!;
  const chapters = (h.state.nodes ?? []).filter((n) => n.kind === 'chapitre' && n.chapter <= 7);
  const cur = chapters.find((c) => c.chapter === p.chapter);
  const [intro, setIntro] = useState(false);
  const traces = (h.state.nodes ?? []).filter((n) => n.kind === 'trace');
  const docs = (h.state.nodes ?? []).filter((n) => n.kind === 'document');
  const elapsed = ((p.finished_at ? new Date(p.finished_at) : new Date()).getTime() - new Date(p.started_at).getTime()) / 1000;
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_260px]">
      <div>
        <p className="text-[11px] tracking-[.25em] text-[#ff6b81]">OPÉRATION JEAN BINOCLE — DOSSIER CLASSIFIÉ</p>
        <p className="mb-3 text-xs italic text-[var(--jb-muted)]">Il en savait trop sur les impôts.</p>
        <div className="jb-progress mb-1"><span style={{ width: `${(p.chapters_done.length / 7) * 100}%` }} /></div>
        <p className="mb-4 text-xs text-[var(--jb-muted)]">{p.chapters_done.length} / 7 chapitres terminés</p>
        <ol className="space-y-2">
          {chapters.map((c) => {
            const done = p.chapters_done.includes(c.chapter), now = c.chapter === p.chapter && p.status !== 'termine';
            return (
              <li key={c.key} className={`jb-card ${now ? '!border-[var(--jb-amber)]' : ''} ${c.open ? '' : 'opacity-50'}`}>
                <div className="flex items-center gap-2">
                  {done ? <CheckCircle2 className="h-4 w-4 text-[var(--jb-green)]" /> : c.open ? <Circle className="h-4 w-4 text-[var(--jb-amber)]" /> : <Lock className="h-4 w-4" />}
                  <span className="text-sm font-semibold">Chapitre {c.chapter} — {c.open ? c.title : '???'}</span>
                </div>
                {now && cur && (
                  <div className="mt-2 text-sm">
                    <p><span className="text-[var(--jb-muted)]">Objectif :</span> {String(cur.content.goal)}</p>
                    <button type="button" className="mt-1 text-xs text-[var(--jb-muted)] underline" onClick={() => setIntro((v) => !v)}>{intro ? 'Masquer' : 'Relire'} le message du chapitre</button>
                    {intro && <p className="mt-2 whitespace-pre-line rounded-lg bg-[#0a1120] p-3 text-[13px]">{String(cur.content.intro)}</p>}
                    <Hints k={cur.key} />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <aside className="flex flex-col gap-3">
        <div className="jb-card text-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--jb-muted)]">Statistiques</p>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1">
            <dt>Indices trouvés</dt><dd>{p.found.length} / {p.total_traces}</dd>
            <dt>Documents consultés</dt><dd>{p.viewed.length} / {p.total_documents}</dd>
            <dt>Objets</dt><dd>{p.items.length}</dd>
            <dt>Codes validés</dt><dd>{p.codes.length}</dd>
            <dt>Aides utilisées</dt><dd>{p.hints_used}</dd>
            <dt>Fausses pistes</dt><dd>{p.false_leads}</dd>
            <dt>Durée</dt><dd>{duration(elapsed)}</dd>
          </dl>
        </div>
        <div className="jb-card text-sm">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--jb-muted)]">Rappel</p>
          <p>Les indices se cachent dans les pages du site : guettez les objets qui flottent. {traces.filter((t) => t.open && !t.done).length > 0
            ? <b className="text-[var(--jb-amber)]">Au moins un indice attend d’être trouvé.</b> : 'Aucun indice en attente pour l’instant.'}</p>
          <p className="mt-1 text-xs text-[var(--jb-muted)]">{docs.filter((d) => d.open && !d.done).length} document(s) non lu(s).</p>
        </div>
        {p.status === 'termine' && <button type="button" className="jb-btn" onClick={() => h.open({ type: 'epilogue' })}>Revoir l’épilogue</button>}
      </aside>
    </div>
  );
}

function Indices() {
  const h = useHunt();
  const traces = (h.state.nodes ?? []).filter((n) => n.kind === 'trace');
  const found = traces.filter((t) => t.done);
  const bonus = traces.filter((t) => t.open && !t.done && t.content.bonus).length;
  return (
    <div>
      {found.length === 0 && <p className="text-sm text-[var(--jb-muted)]">Aucun indice trouvé pour l’instant.</p>}
      <ul className="grid gap-2 sm:grid-cols-2">
        {found.map((t) => (
          <li key={t.key}><button type="button" onClick={() => h.open({ type: 'trace', key: t.key })} className="jb-card flex w-full items-center gap-3 text-left hover:!border-[var(--jb-amber)]">
            <MapPin className="h-5 w-5 shrink-0 text-[var(--jb-amber)]" /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{t.title}</span>
              <span className="text-xs text-[var(--jb-muted)]">Trouvé sur : {PAGE_NAMES[t.route ?? ''] ?? t.route}{t.content.bonus ? ' · bonus' : ''}</span></span>
          </button></li>
        ))}
      </ul>
      {bonus > 0 && <p className="mt-3 text-xs text-[var(--jb-muted)]">Psst : {bonus} indice(s) bonus traîne(nt) quelque part.</p>}
    </div>
  );
}

function Documents() {
  const h = useHunt();
  const objects = (h.state.nodes ?? []).filter((n) => n.kind === 'objet' && n.open);
  return (
    <div className="space-y-4">
      {objects.map((o) => {
        const docs = h.children(o.key).filter((d) => d.kind === 'document');
        if (!docs.length) return null;
        return (
          <section key={o.key}>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--jb-muted)]">{o.title}</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {docs.map((d) => (
                <li key={d.key}><button type="button" disabled={!d.open} onClick={() => h.open(['o_telephone', 'o_carnet', 'o_dossier'].includes(o.key) || d.key === 'd_preuves' ? { type: 'object', key: o.key } : { type: 'doc', key: d.key })}
                  className="jb-card flex w-full items-center gap-3 text-left hover:!border-[var(--jb-amber)] disabled:opacity-50">
                  {d.open ? <FileText className="h-5 w-5 shrink-0 text-[#e0c07a]" /> : <Lock className="h-5 w-5 shrink-0" />}
                  <span className="flex-1 text-sm">{d.title}</span>{d.open && !d.done && <span className="jb-chip">nouveau</span>}
                </button></li>
              ))}
            </ul>
          </section>
        );
      })}
      {objects.length === 0 && <p className="text-sm text-[var(--jb-muted)]">Aucun document pour l’instant.</p>}
    </div>
  );
}

function Options() {
  const h = useHunt();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="max-w-lg space-y-4 text-sm">
      <div className="jb-card flex items-center justify-between gap-3">
        <span>Sons de l’opération</span>
        <button type="button" className="jb-btn jb-btn-ghost" onClick={() => h.setSound(!h.sound)}>{h.sound ? <><Volume2 className="h-4 w-4" />Activés</> : <><VolumeX className="h-4 w-4" />Coupés</>}</button>
      </div>
      <div className="jb-card">
        <p className="font-semibold">Quitter l’opération</p>
        <p className="mb-2 text-[var(--jb-muted)]">Le site redevient exactement normal. Votre progression est conservée : vous reprendrez là où vous en étiez en réactivant le signal.</p>
        <button type="button" className="jb-btn jb-btn-red" onClick={h.quit}>QUITTER L’OPÉRATION</button>
      </div>
      <div className="jb-card">
        <p className="font-semibold">Recommencer depuis le début</p>
        <p className="mb-2 text-[var(--jb-muted)]">Efface votre progression dans l’opération (indices, objets, codes, statistiques et badge).</p>
        {!confirm ? <button type="button" className="jb-btn jb-btn-ghost" onClick={() => setConfirm(true)}><RotateCcw className="h-4 w-4" />Recommencer…</button> : (
          <div className="rounded-lg border border-[var(--jb-red)] p-3">
            <p className="mb-2">Confirmer ? Toute la progression de l’opération sera définitivement effacée.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="jb-btn jb-btn-red" disabled={busy} onClick={async () => { setBusy(true); await h.reset().finally(() => setBusy(false)); setConfirm(false); }}>Oui, tout recommencer</button>
              <button type="button" className="jb-btn jb-btn-ghost" onClick={() => setConfirm(false)}>Annuler</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
