import { EMBED_ALLOW, EMBED_SANDBOX, type Embed } from '@/lib/embed';

/** Contenu intégré (vidéo, carte, document) dans un cadre isolé. */
export function EmbedFrame({ embed }: { embed: Embed }) {
  return (
    <iframe src={embed.src} title="Contenu intégré" loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
      sandbox={EMBED_SANDBOX} allow={EMBED_ALLOW} allowFullScreen
      className="w-full rounded-lg border border-border bg-surface-2" style={{ height: embed.height }} />
  );
}
