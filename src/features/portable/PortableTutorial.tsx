import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, PlayCircle, Smartphone, X } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

export const PORTABLE_ADDRESS = `${window.location.host}/portable`;
const VIDEO = '/tutoriels/version-portable.mp4';
const POSTER = '/tutoriels/version-portable.jpg';

const STEPS: { title: string; text: string }[] = [
  { title: 'Créez votre identifiant', text: 'Sur cette page, carte « Identifiant de connexion » : un identifiant et un mot de passe.' },
  { title: 'Ouvrez l’appli Browser du téléphone en jeu', text: 'Tapez l’adresse de la version portable dans la barre de recherche.' },
  { title: 'Connectez-vous', text: 'Saisissez votre identifiant et votre mot de passe, puis « Se connecter ».' },
  { title: 'Après un redémarrage du serveur', text: 'Saisissez simplement de nouveau votre identifiant et votre mot de passe. Astuce : ajoutez la page aux favoris.' },
];

function CopyAddress() {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={() => { void navigator.clipboard?.writeText(PORTABLE_ADDRESS).then(() => { setDone(true); window.setTimeout(() => setDone(false), 1500); }); }}
      className="inline-flex max-w-full items-center gap-2 rounded-lg border border-border bg-surface-2 px-3 py-1.5 font-mono text-sm hover:border-primary" title="Copier l’adresse">
      <span className="truncate">{PORTABLE_ADDRESS}</span>{done ? <Check className="h-4 w-4 shrink-0 text-success" /> : <Copy className="h-4 w-4 shrink-0 text-muted" />}
    </button>
  );
}

/** Tutoriel « mettre la version portable sur le téléphone en jeu » : étapes et vidéo. */
export function PortableTutorial() {
  return (
    <Card title="Tutoriel : la mettre sur le téléphone en jeu" description="En une minute, avec la vidéo ci-dessous." icon={<PlayCircle />}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <video src={VIDEO} poster={POSTER} controls playsInline preload="none" className="w-full rounded-xl border border-border bg-black" />
        <div className="space-y-3">
          <ol className="space-y-3">{STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-ink">{i + 1}</span>
              <div className="text-sm"><p className="font-semibold">{s.title}</p><p className="text-muted">{s.text}</p></div>
            </li>))}</ol>
          <div><p className="mb-1 text-xs font-medium text-muted">Adresse à taper sur le téléphone</p><CopyAddress /></div>
        </div>
      </div>
    </Card>
  );
}

const SEEN_KEY = 'portable-tuto-dismissed';

/** Encart d'accueil : présente la version portable aux personnes qui y ont accès. */
export function PortableHomeBanner() {
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } });
  const [video, setVideo] = useState(false);
  if (hidden) return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* stockage indisponible */ } };
  return (
    <section className="relative mb-6 flex flex-wrap items-center gap-4 rounded-xl border border-primary/30 bg-primary-soft p-4 shadow-card">
      <button type="button" onClick={dismiss} className="absolute right-2 top-2 rounded p-1 text-muted hover:bg-surface-2" aria-label="Masquer"><X className="h-4 w-4" /></button>
      <Smartphone className="h-9 w-9 shrink-0 text-primary" />
      <div className="min-w-0 flex-1 pr-6">
        <p className="font-semibold">Nouveau : la version portable sur le téléphone en jeu</p>
        <p className="text-sm text-muted">Impôts, rétentions et radiations depuis le navigateur du téléphone, avec votre identifiant et votre mot de passe.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setVideo(true)}><PlayCircle /> Voir la vidéo</Button>
        <Link to="/version-portable" className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-ink hover:opacity-90"><Smartphone className="h-4 w-4" /> Créer mon identifiant</Link>
      </div>
      <Modal open={video} title="Version portable : tutoriel" onClose={() => setVideo(false)} size="lg" footer={<Button variant="secondary" onClick={() => setVideo(false)}>Fermer</Button>}>
        <video src={VIDEO} poster={POSTER} controls autoPlay playsInline className="w-full rounded-xl bg-black" />
        <p className="mt-3 text-sm text-muted">Adresse à taper sur le téléphone : <span className="font-mono text-ink">{PORTABLE_ADDRESS}</span></p>
      </Modal>
    </section>
  );
}
