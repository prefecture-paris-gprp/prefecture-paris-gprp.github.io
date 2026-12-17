import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarCheck, Download, FileStack, FileText, Megaphone, Pin, ScrollText, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { dayKey } from '@/features/calendar/dates';
import { ArreteHtml, ArretePdf } from './ArreteDocument';
import { arreteDocOf } from './arreteText';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { formatDate } from '@/lib/format';
import { fileSize, RichText } from '@/features/info/api';
import { ARRETE_STATE, publicUrl, type ArreteState, type PostKind, type PublicPost } from './api';

const usePosts = (kind: PostKind) => useQuery(async () => unwrap(await supabase.rpc('citizen_posts_public', { p_kind: kind })) as PublicPost[], [kind]);

function StateBadge({ p }: { p: PublicPost }) {
  if (p.kind !== 'arrete') return null;
  const s = ARRETE_STATE[p.state as ArreteState];
  return s ? <Badge tone={s.tone}>{s.label}</Badge> : null;
}

function validity(p: PublicPost) {
  if (p.kind !== 'arrete') return null;
  if (p.effective_from && p.effective_until) return `Du ${formatDate(p.effective_from)} au ${formatDate(p.effective_until)}`;
  if (p.effective_from) return `À compter du ${formatDate(p.effective_from)}`;
  if (p.effective_until) return `Jusqu’au ${formatDate(p.effective_until)}`;
  return `Depuis le ${formatDate(p.published_at)}`;
}

// -----------------------------------------------------------------------------
// Accueil
// -----------------------------------------------------------------------------
export function CitizenHome() {
  const infos = usePosts('information');
  const arretes = usePosts('arrete');
  const inForce = (arretes.data ?? []).filter((a) => a.state === 'en_vigueur').length;
  const tiles = [
    { to: '/citoyens/informations', icon: Megaphone, title: 'Informations citoyens', text: 'Annonces, fermetures, démarches et actualités de la Préfecture.', meta: infos.data ? `${infos.data.length} publication(s)` : null },
    { to: '/citoyens/arretes', icon: ScrollText, title: 'Arrêtés en vigueur', text: 'Les arrêtés préfectoraux applicables, à venir et abrogés.', meta: arretes.data ? `${inForce} en vigueur` : null },
    { to: '/citoyens/rendez-vous', icon: CalendarCheck, title: 'Prendre rendez-vous', text: 'Demandez un rendez-vous à un agent ; il accepte ou vous propose un autre créneau.', meta: 'Connexion Discord' },
    { to: '/citoyens/demarches', icon: FileStack, title: 'Démarches', text: 'Créer une association, organiser un événement ou suggérer une idée d’événement.', meta: 'Connexion Discord' },
  ];
  return (
    <div className="space-y-8">
      <section className="rounded-2xl bg-sidebar p-6 text-sidebar-ink sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sidebar-muted">République française · Jeu de rôle</p>
        <h1 className="mt-2 text-2xl font-semibold text-white sm:text-3xl">Espace citoyen</h1>
        <p className="mt-2 max-w-2xl text-sm text-sidebar-ink/80 sm:text-base">Consultez librement les informations et les arrêtés de la Préfecture de Police. Aucune connexion n’est nécessaire, sauf pour demander un rendez-vous ou déposer une démarche.</p>
      </section>
      <div className="grid gap-3 sm:grid-cols-2">
        {tiles.map((t) => (
          <Link key={t.to} to={t.to} className="group flex flex-col rounded-xl border border-border bg-surface p-4 shadow-sm transition hover:border-primary/50">
            <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-primary-soft text-primary"><t.icon className="h-5 w-5" /></span>
            <span className="font-semibold">{t.title}</span>
            <span className="mt-1 flex-1 text-sm text-muted">{t.text}</span>
            <span className="mt-3 flex items-center justify-between text-xs text-primary">{t.meta ?? ' '}<ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" /></span>
          </Link>))}
      </div>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Dernières informations</h2>
        <AsyncView state={infos}>{(items) => items.length === 0
          ? <EmptyState title="Aucune information publiée" />
          : <PostList items={items.slice(0, 3)} base="/citoyens/informations" />}</AsyncView>
      </section>
    </div>
  );
}

function PostList({ items, base }: { items: PublicPost[]; base: string }) {
  const navigate = useNavigate();
  return (
    <ul className="space-y-3">{items.map((p) => (
      <li key={p.id}>
        <button type="button" onClick={() => navigate(`${base}/${p.id}`)}
          className={`w-full rounded-xl border bg-surface p-4 text-left shadow-sm transition hover:border-primary/50 ${p.pinned ? 'border-l-4 border-l-primary' : 'border-border'}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {p.ref && <span className="font-mono font-semibold text-primary">{p.ref}</span>}
            <StateBadge p={p} />
            {p.category && <Badge>{p.category}</Badge>}
            {p.pinned && <span className="inline-flex items-center gap-1 text-primary"><Pin className="h-3.5 w-3.5" /> À la une</span>}
            <span className="ml-auto text-muted">{p.kind === 'arrete' ? validity(p) : formatDate(p.published_at)}</span>
          </div>
          <h3 className="mt-2 text-base font-semibold sm:text-lg">{p.title}</h3>
          {(p.summary || p.body) && <p className="mt-1 line-clamp-2 text-sm text-muted">{p.summary ?? p.body.replace(/[*#]/g, '').replace(/\s+/g, ' ')}</p>}
        </button>
      </li>))}</ul>
  );
}

// -----------------------------------------------------------------------------
// Informations
// -----------------------------------------------------------------------------
export function CitizenInfoPage() {
  const { id } = useParams();
  const q = usePosts('information');
  const [cat, setCat] = useState('');
  if (id) return <AsyncView state={q}>{(items) => <PostDetail post={items.find((p) => p.id === id)} back="/citoyens/informations" />}</AsyncView>;
  return (
    <>
      <Heading title="Informations citoyens" subtitle="Annonces et actualités publiées par la Préfecture de Police." />
      <AsyncView state={q}>{(items) => {
        const cats = [...new Set(items.map((p) => p.category).filter(Boolean))] as string[];
        const visible = items.filter((p) => !cat || p.category === cat);
        return (<>
          {cats.length > 0 && <Chips value={cat} onChange={setCat} options={[['', 'Tout'], ...cats.map((c) => [c, c] as [string, string])]} />}
          {visible.length === 0 ? <EmptyState title="Aucune information publiée">Les annonces de la Préfecture apparaîtront ici.</EmptyState> : <PostList items={visible} base="/citoyens/informations" />}
        </>);
      }}</AsyncView>
    </>
  );
}

// -----------------------------------------------------------------------------
// Arrêtés
// -----------------------------------------------------------------------------
type ArreteFilter = 'en_vigueur' | 'a_venir' | 'fin' | 'tout';
export function CitizenArretesPage() {
  const { id } = useParams();
  const q = usePosts('arrete');
  const [filter, setFilter] = useState<ArreteFilter>('en_vigueur');
  const [search, setSearch] = useState('');
  const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = useMemo(() => (q.data ?? []).filter((p) =>
    (filter === 'tout' || (filter === 'fin' ? p.state === 'abroge' || p.state === 'expire' : p.state === filter))
    && (!search.trim() || norm(`${p.ref ?? ''} ${p.title} ${p.summary ?? ''} ${p.body} ${p.category ?? ''}`).includes(norm(search.trim())))), [q.data, filter, search]);
  if (id) return <AsyncView state={q}>{(items) => <PostDetail post={items.find((p) => p.id === id)} back="/citoyens/arretes" />}</AsyncView>;
  const count = (f: ArreteFilter) => (q.data ?? []).filter((p) => (f === 'fin' ? p.state === 'abroge' || p.state === 'expire' : p.state === f)).length;
  return (
    <>
      <Heading title="Arrêtés préfectoraux" subtitle="Arrêtés applicables, à venir, et historique des arrêtés abrogés ou expirés." />
      <div className="mb-3 flex items-center gap-2 rounded-lg border border-border bg-surface px-3">
        <Search className="h-4 w-4 shrink-0 text-muted" />
        <input type="search" aria-label="Rechercher un arrêté" placeholder="Rechercher (numéro, titre, texte)…" value={search} onChange={(e) => setSearch(e.target.value)}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none" />
      </div>
      <Chips value={filter} onChange={(v) => setFilter(v as ArreteFilter)}
        options={[['en_vigueur', `En vigueur (${count('en_vigueur')})`], ['a_venir', `À venir (${count('a_venir')})`], ['fin', `Abrogés et expirés (${count('fin')})`], ['tout', 'Tous']]} />
      <AsyncView state={q}>{() => list.length === 0
        ? <EmptyState title={search ? 'Aucun arrêté ne correspond' : filter === 'en_vigueur' ? 'Aucun arrêté en vigueur' : 'Aucun arrêté'} />
        : <PostList items={list} base="/citoyens/arretes" />}</AsyncView>
    </>
  );
}

// -----------------------------------------------------------------------------
// Commun
// -----------------------------------------------------------------------------
export function Heading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </div>
  );
}

function Chips({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={`rounded-full border px-3 py-1 text-sm ${value === v ? 'border-primary bg-primary text-primary-ink' : 'border-border bg-surface hover:bg-surface-2'}`}>{l}</button>))}
    </div>
  );
}

export function PostFiles({ files }: { files: PublicPost['files'] }) {
  const images = files.filter((f) => /^image\//.test(f.mime));
  const docs = files.filter((f) => !/^image\//.test(f.mime));
  if (!files.length) return null;
  return (
    <div className="space-y-3">
      {images.length > 0 && <div className={`grid gap-2 ${images.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {images.map((f) => <a key={f.path} href={publicUrl(f.path)} target="_blank" rel="noopener noreferrer">
          <img src={publicUrl(f.path)} alt={f.name} loading="lazy" className="max-h-[480px] w-full rounded-lg border border-border bg-surface-2 object-contain" /></a>)}
      </div>}
      {docs.length > 0 && <ul className="space-y-1">{docs.map((f) => (
        <li key={f.path}><a href={publicUrl(f.path)} target="_blank" rel="noopener noreferrer" download={f.name}
          className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
          <FileText className="h-4 w-4 shrink-0 text-muted" /><span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-xs text-muted">{fileSize(f.size)}</span><Download className="h-4 w-4 text-muted" />
        </a></li>))}</ul>}
    </div>
  );
}

/** Affichage d'une publication (aussi utilisé en aperçu côté Préfecture). */
export function PostBody({ post }: { post: PublicPost }) {
  const official = post.kind === 'arrete' && !!post.model;
  const doc = useMemo(() => (official ? arreteDocOf(post, dayKey(new Date())) : null), [official, post]);
  const [pdf, setPdf] = useState(false);
  return (
    <article className="rounded-xl border border-border bg-surface p-5 shadow-sm sm:p-8">
      {post.kind === 'arrete' && <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">Préfecture de Police · Arrêté préfectoral</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {post.ref && <span className="font-mono text-sm font-semibold text-primary">{official ? `n°${post.ref}` : post.ref}</span>}
        <StateBadge p={post} />
        {post.category && <Badge>{post.category}</Badge>}
      </div>
      <h1 className="mt-2 text-xl font-semibold sm:text-2xl">{post.title}</h1>
      <p className="mt-1 text-sm text-muted">
        {post.kind === 'arrete' ? validity(post) : `Publié le ${formatDate(post.published_at)}`}
      </p>
      {post.state === 'abroge' && <p className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">Abrogé le {formatDate(post.ended_at)}{post.end_reason ? ` — ${post.end_reason}` : ''}</p>}
      {post.summary && <p className="mt-4 text-[15px] font-medium">{post.summary}</p>}
      {doc && <div className="mt-4">
        <Button variant={pdf ? 'secondary' : 'primary'} onClick={() => setPdf(!pdf)}><FileText /> {pdf ? 'Lire en texte' : 'Arrêté officiel (PDF)'}</Button>
      </div>}
      {doc ? <div className="mt-4">{pdf ? <ArretePdf doc={doc} /> : <ArreteHtml doc={doc} />}</div>
        : post.body.trim() && <div className="mt-4"><RichText text={post.body} /></div>}
      {post.files.length > 0 && <div className="mt-6"><PostFiles files={post.files} /></div>}
      {!doc && post.signed_by && <p className="mt-8 text-right text-sm"><span className="text-muted">Signé : </span><span className="font-semibold">{post.signed_by}</span></p>}
    </article>
  );
}

function PostDetail({ post, back }: { post: PublicPost | undefined; back: string }) {
  return (
    <div className="space-y-4">
      <Link to={back} className="inline-flex items-center gap-1 text-sm text-primary"><ArrowLeft className="h-4 w-4" /> Retour</Link>
      {post ? <PostBody post={post} /> : <EmptyState title="Publication introuvable">Elle a peut-être été retirée.</EmptyState>}
    </div>
  );
}
