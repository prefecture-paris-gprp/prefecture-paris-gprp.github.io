import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, FilePlus2, FileText, Pencil, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { useAuth } from '@/auth/AuthProvider';
import { PageHeader, Card } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { DataTable } from '@/components/ui/DataTable';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDate, formatDateTime } from '@/lib/format';
import { FIELD_TYPES, type GeneratedDoc } from './engine';
import { loadTemplates, type TemplateRow } from './api';
import { GenerateForm } from './GenerateForm';
import { TemplateEditor } from './TemplateEditor';
import type { AiDocument } from './aiDoc';

type AiDocRow = Omit<AiDocument, 'content' | 'updated_by_name'>;

const TABS = ['generer', 'ia', 'documents', 'modeles'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { generer: 'Générer un document', ia: 'Rédiger avec l’IA', documents: 'Documents générés', modeles: 'Modèles' };

export function GeneratorPage() {
  const { can } = useAuth();
  const manage = can({ all: ['docgen.manage'] });
  const [params, setParams] = useSearchParams();
  const tabs = TABS.filter((t) => t !== 'modeles' || manage);
  const tab = (tabs as readonly string[]).includes(params.get('onglet') ?? '') ? params.get('onglet') as Tab : 'generer';
  const q = useQuery(async () => {
    const [templates, docs, aiDocs] = await Promise.all([loadTemplates(),
      supabase.from('generated_documents').select('id, ref, template_id, version_id, title, values, created_by, created_by_name, created_at').order('created_at', { ascending: false }).limit(500),
      supabase.from('ai_documents').select('id, ref, doc_type, title, created_by, created_by_name, created_at, updated_at').order('updated_at', { ascending: false }).limit(500)]);
    return { templates, docs: unwrap(docs) as GeneratedDoc[], aiDocs: (aiDocs.error ? [] : aiDocs.data) as AiDocRow[] };
  }, []);
  return (
    <>
      <PageHeader eyebrow="Documents" title="Générateur de documents"
        subtitle="Choisissez un modèle, remplissez le formulaire : le document est produit avec vos valeurs à la place des balises." />
      <div role="tablist" aria-label="Rubriques" className="mb-4 flex flex-wrap gap-1 border-b border-border">
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setParams({ onglet: t })}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${tab === t ? 'border-primary font-semibold text-primary' : 'border-transparent text-muted hover:text-ink'}`}>{TAB_LABEL[t]}</button>))}
      </div>
      <AsyncView state={q}>{(d) => (
        tab === 'generer' ? <GenerateTab templates={d.templates} manage={manage} onManage={() => setParams({ onglet: 'modeles' })} />
          : tab === 'ia' ? <AiTab docs={d.aiDocs} manage={manage} />
          : tab === 'documents' ? <DocumentsTab docs={d.docs} templates={d.templates} manage={manage} />
            : <TemplatesTab templates={d.templates} reload={q.reload} />)}</AsyncView>
    </>
  );
}

function GenerateTab({ templates, manage, onManage }: { templates: TemplateRow[]; manage: boolean; onManage: () => void }) {
  const [open, setOpen] = useState<TemplateRow | null>(null);
  const list = templates.filter((t) => !t.archived_at && t.last);
  if (!list.length) return <EmptyState title="Aucun modèle de document">{manage ? <Button className="mt-3" onClick={onManage}><Plus /> Créer un modèle</Button> : 'Un gestionnaire doit d’abord créer un modèle.'}</EmptyState>;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((t) => (
          <Card key={t.id} title={t.name} icon={<FileText />} description={t.description ?? undefined}>
            <p className="text-sm text-muted">{t.last!.fields.length} case{t.last!.fields.length > 1 ? 's' : ''} à remplir · {t.last!.format.toUpperCase()}</p>
            <Button className="mt-3 w-full" onClick={() => setOpen(t)}><FilePlus2 /> Remplir et générer</Button>
          </Card>))}
      </div>
      {open && <GenerateForm template={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function AiTab({ docs, manage }: { docs: AiDocRow[]; manage: boolean }) {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <Card title="Rédiger n’importe quel document avec l’IA" icon={<Sparkles />}
        description="Note de service, convocation, attestation, courrier, communiqué, décision… sur le papier officiel des arrêtés, avec un gabarit adapté au type de document. Vous relisez et modifiez tout avant d’enregistrer.">
        <Button onClick={() => navigate('/generateur/ia/nouveau')}><Sparkles /> Nouveau document</Button>
      </Card>
      <DataTable rows={docs} rowKey={(d) => d.id} onRowClick={(d) => navigate(`/generateur/ia/${d.id}`)}
        empty={manage ? 'Aucun document rédigé' : 'Vous n’avez encore rédigé aucun document'} columns={[
          { key: 'ref', header: 'Référence', value: (d) => d.ref, render: (d) => <span className="font-mono text-xs">{d.ref}</span> },
          { key: 'title', header: 'Titre', value: (d) => d.title, render: (d) => <span className="font-medium">{d.title}</span> },
          { key: 'type', header: 'Type', value: (d) => d.doc_type, render: (d) => <Badge>{d.doc_type}</Badge> },
          ...(manage ? [{ key: 'by', header: 'Auteur', value: (d: AiDocRow) => d.created_by_name ?? '', render: (d: AiDocRow) => d.created_by_name ?? '—' }] : []),
          { key: 'at', header: 'Modifié le', value: (d) => d.updated_at, render: (d) => formatDateTime(d.updated_at) },
        ]} />
    </div>
  );
}

function DocumentsTab({ docs, templates, manage }: { docs: GeneratedDoc[]; templates: TemplateRow[]; manage: boolean }) {
  const navigate = useNavigate();
  const tplName = (id: string) => templates.find((t) => t.id === id)?.name ?? '—';
  return (
    <DataTable rows={docs} rowKey={(d) => d.id} onRowClick={(d) => navigate(`/generateur/document/${d.id}`)}
      empty={manage ? 'Aucun document généré' : 'Vous n’avez encore généré aucun document'} columns={[
        { key: 'ref', header: 'Référence', value: (d) => d.ref, render: (d) => <span className="font-mono text-xs">{d.ref}</span> },
        { key: 'title', header: 'Titre', value: (d) => d.title, render: (d) => <span className="font-medium">{d.title}</span> },
        { key: 'tpl', header: 'Modèle', value: (d) => tplName(d.template_id), render: (d) => tplName(d.template_id) },
        ...(manage ? [{ key: 'by', header: 'Auteur', value: (d: GeneratedDoc) => d.created_by_name ?? '', render: (d: GeneratedDoc) => d.created_by_name ?? '—' }] : []),
        { key: 'at', header: 'Date', value: (d) => d.created_at, render: (d) => formatDateTime(d.created_at) },
      ]} />
  );
}

function TemplatesTab({ templates, reload }: { templates: TemplateRow[]; reload: () => Promise<void> }) {
  const toast = useToast();
  const [edit, setEdit] = useState<TemplateRow | 'new' | null>(null);
  const [archived, setArchived] = useState(false);
  const list = templates.filter((t) => !!t.archived_at === archived);
  const typeLabel = (t: string) => FIELD_TYPES.find((x) => x.value === t)?.label ?? t;
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Modèles archivés</label>
        <Button onClick={() => setEdit('new')}><Plus /> Nouveau modèle</Button>
      </div>
      {list.length === 0 ? <EmptyState title={archived ? 'Aucun modèle archivé' : 'Aucun modèle'}>Déposez un document Word, odt ou PDF contenant des balises comme {'{{nom}}'}.</EmptyState> : (
        <div className="space-y-3">{list.map((t) => (
          <Card key={t.id} title={t.name} description={t.description ?? undefined} icon={<FileText />} actions={<div className="flex flex-wrap gap-2">
            {!t.archived_at && <Button size="sm" variant="secondary" onClick={() => setEdit(t)}><Pencil /> Modifier</Button>}
            <Button size="sm" variant="ghost" onClick={async () => {
              try { unwrap(await supabase.rpc('doc_template_archive', { p_template: t.id, p_archived: !t.archived_at })); toast('success', t.archived_at ? 'Modèle restauré' : 'Modèle archivé'); await reload(); }
              catch (e) { toast('danger', errorMessage(e)); }
            }}>{t.archived_at ? <><RotateCcw /> Restaurer</> : <><Archive /> Archiver</>}</Button></div>}>
            {t.last && <>
              <p className="text-sm text-muted">Version {t.last.version} du {formatDate(t.last.created_at)} · {t.last.file_name} · {t.last.tags.length} balise{t.last.tags.length > 1 ? 's' : ''}</p>
              <div className="mt-2 flex flex-wrap gap-1">{t.last.fields.map((f) => <Badge key={f.key} tone={f.required ? 'info' : 'neutral'}>{f.label} · {typeLabel(f.type)}</Badge>)}</div>
            </>}
          </Card>))}</div>)}
      {edit && <TemplateEditor row={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={async () => { setEdit(null); await reload(); }} />}
    </>
  );
}
