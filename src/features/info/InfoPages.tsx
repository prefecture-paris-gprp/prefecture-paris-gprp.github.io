import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, BellRing, Megaphone, Paperclip, Pencil, Pin, Plus, RotateCcw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { Attachments, AUDIENCE_LABEL, KIND_LABEL, RichText, type Announcement, type AnnouncementFile } from './api';
import { AnnouncementEditor } from './AnnouncementEditor';

const canManage = (can: ReturnType<typeof useAuth>['can'], a: Pick<Announcement, 'audience'>) =>
  a.audience === 'prefecture' ? can({ all: ['info.publish'] }) : a.audience === 'entreprises' ? can({ all: ['info.companies'] })
    : a.audience === 'services' ? can({ any: ['info.publish', 'budget.manage'] }) : can({ all: ['info.publish', 'info.companies'] });

export function InfoListPage() {
  const { can } = useAuth();
  const publisher = can({ any: ['info.publish', 'info.companies', 'budget.manage'] });
  const navigate = useNavigate();
  const [filter, setFilter] = useState<'tout' | Announcement['kind']>('tout');
  const [archived, setArchived] = useState(false);
  const [create, setCreate] = useState(false);
  const q = useQuery(async () => {
    const [a, f, r] = await Promise.all([
      supabase.from('announcements').select('*').order('published_at', { ascending: false }).limit(300),
      supabase.from('announcement_files').select('announcement_id, is_image'),
      supabase.from('announcement_reads').select('announcement_id'),
    ]);
    return { items: unwrap(a) as Announcement[], files: unwrap(f) as Pick<AnnouncementFile, 'announcement_id' | 'is_image'>[], read: new Set((unwrap(r) as { announcement_id: string }[]).map((x) => x.announcement_id)) };
  }, []);
  return (
    <>
      <PageHeader eyebrow="Général" title="Informations" subtitle="Informations et notes de service de l’administration."
        actions={publisher && <Button onClick={() => setCreate(true)}><Plus /> Nouvelle information</Button>} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(['tout', 'note_service', 'information'] as const).map((k) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
            className={`rounded-full border px-3 py-1 text-sm ${filter === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>
            {k === 'tout' ? 'Tout' : k === 'note_service' ? 'Notes de service' : 'Informations'}</button>))}
        {publisher && <label className="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archivées et expirées</label>}
      </div>
      <AsyncView state={q}>{({ items, files, read }) => {
        const today = new Date().toISOString().slice(0, 10);
        const visible = items.filter((a) => (filter === 'tout' || a.kind === filter) && (archived ? (!!a.archived_at || (a.expires_on != null && a.expires_on < today)) : (!a.archived_at && !(a.expires_on && a.expires_on < today))))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.published_at.localeCompare(a.published_at));
        if (!visible.length) return <EmptyState title={archived ? 'Aucune information archivée' : 'Aucune information pour le moment'}>Les informations et notes de service publiées apparaîtront ici.</EmptyState>;
        return (
          <ul className="space-y-3">{visible.map((a) => {
            const fs = files.filter((f) => f.announcement_id === a.id);
            const excerpt = a.body.replace(/<iframe\b[^>]*>(\s*<\/iframe>)?/gi, ' ').replace(/[*#]/g, '').replace(/\s+/g, ' ').trim();
            return (
              <li key={a.id}>
                <button type="button" onClick={() => navigate(`/informations/${a.id}`)}
                  className={`w-full rounded-xl border bg-surface p-4 text-left shadow-sm transition hover:border-primary/50 ${a.kind === 'note_service' ? 'border-l-4 border-l-primary' : 'border-border'}`}>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge tone={a.kind === 'note_service' ? 'info' : 'neutral'}>{KIND_LABEL[a.kind]}</Badge>
                    {a.pinned && <span className="inline-flex items-center gap-1 text-primary"><Pin className="h-3.5 w-3.5" /> Épinglée</span>}
                    {!read.has(a.id) && <Badge tone="warning">Non lue</Badge>}
                    {publisher && <Badge>{AUDIENCE_LABEL[a.audience]}</Badge>}
                    {publisher && a.popup && <span className="inline-flex items-center gap-1 text-muted"><BellRing className="h-3.5 w-3.5" /> Fenêtre</span>}
                    <span className="ml-auto text-muted">{formatDate(a.published_at)}</span>
                  </div>
                  <h2 className="mt-2 text-lg font-semibold">{a.title}</h2>
                  {excerpt && <p className="mt-1 line-clamp-2 text-sm text-muted">{excerpt}</p>}
                  <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                    <span>{a.author_name ?? 'Administration'}</span>
                    {fs.length > 0 && <span className="inline-flex items-center gap-1"><Paperclip className="h-3.5 w-3.5" />{fs.filter((f) => f.is_image).length > 0 && `${fs.filter((f) => f.is_image).length} image(s)`}{fs.some((f) => f.is_image) && fs.some((f) => !f.is_image) && ' · '}{fs.filter((f) => !f.is_image).length > 0 && `${fs.filter((f) => !f.is_image).length} fichier(s)`}</span>}
                  </p>
                </button>
              </li>);
          })}</ul>);
      }}</AsyncView>
      {create && <AnnouncementEditor item={null} files={[]} onClose={() => setCreate(false)} onSaved={(id) => navigate(`/informations/${id}`)} />}
    </>
  );
}

export function InfoDetailPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const q = useQuery(async () => {
    const a = unwrap(await supabase.from('announcements').select('*').eq('id', id).maybeSingle()) as Announcement | null;
    if (!a) return null;
    const files = unwrap(await supabase.from('announcement_files').select('*').eq('announcement_id', id).order('sort_order')) as AnnouncementFile[];
    await supabase.rpc('announcement_mark_read', { p_id: id });
    const reads = canManage(can, a) ? ((await supabase.rpc('announcement_read_count', { p_id: id })).data as number | null) : null;
    return { a, files, reads };
  }, [id]);
  return (
    <AsyncView state={q}>{(d) => {
      if (!d) return <EmptyState title="Information introuvable"><Link className="underline" to="/informations">Retour aux informations</Link></EmptyState>;
      const { a, files, reads } = d;
      const manage = canManage(can, a);
      return (
        <>
          <PageHeader eyebrow={`${KIND_LABEL[a.kind]} · ${formatDateTime(a.published_at)}`} title={a.title}
            subtitle={`${a.author_name ?? 'Administration'}${a.updated_at.slice(0, 16) !== a.published_at.slice(0, 16) ? ` · modifiée le ${formatDateTime(a.updated_at)}` : ''}`}
            actions={<div className="flex flex-wrap gap-2">
              <Link to="/informations"><Button variant="secondary"><ArrowLeft /> Informations</Button></Link>
              {manage && <Button variant="secondary" onClick={() => setEdit(true)}><Pencil /> Modifier</Button>}
              {manage && <Button variant="ghost" onClick={async () => {
                try { unwrap(await supabase.rpc('announcement_archive', { p_id: a.id, p_archived: !a.archived_at })); toast('success', a.archived_at ? 'Information restaurée' : 'Information archivée'); await q.reload(); }
                catch (e) { toast('danger', errorMessage(e)); }
              }}>{a.archived_at ? <><RotateCcw /> Restaurer</> : <><Archive /> Archiver</>}</Button>}
            </div>} />
          <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
            <Card>
              <div className="space-y-5">
                {a.body.trim() && <RichText text={a.body} />}
                <Attachments files={files} />
              </div>
            </Card>
            {manage && <Card title="Diffusion" icon={<Megaphone />}>
              <dl className="space-y-2 text-sm">
                <div><dt className="text-xs text-muted">Destinataires</dt><dd className="font-medium">{AUDIENCE_LABEL[a.audience]}</dd></div>
                <div><dt className="text-xs text-muted">Fenêtre à la connexion</dt><dd className="font-medium">{a.popup ? 'Oui' : 'Non'}</dd></div>
                <div><dt className="text-xs text-muted">Lue par</dt><dd className="font-medium">{reads ?? 0} personne(s)</dd></div>
                {a.expires_on && <div><dt className="text-xs text-muted">Visible jusqu’au</dt><dd className="font-medium">{formatDate(a.expires_on)}</dd></div>}
                {a.archived_at && <div><dt className="text-xs text-muted">Archivée le</dt><dd className="font-medium">{formatDateTime(a.archived_at)}</dd></div>}
              </dl>
            </Card>}
          </div>
          {edit && <AnnouncementEditor item={a} files={files} onClose={() => setEdit(false)} onSaved={async () => { setEdit(false); await q.reload(); }} />}
        </>);
    }}</AsyncView>
  );
}
