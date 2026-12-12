import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Hand, Inbox } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useQuery, unwrap } from '@/lib/useQuery';
import { PageHeader } from '@/components/ui/Card';
import { AsyncView } from '@/components/ui/AsyncView';
import { Badge, EmptyState } from '@/components/ui/Feedback';
import { Button } from '@/components/ui/Button';
import { SelectField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/format';
import { KIND_LABEL, STATUS, type InboxThread } from './api';
import { ContactThread } from './ContactThread';

type Filter = 'todo' | 'all' | 'clos';

/** Messages reçus depuis l'espace Contact (citoyens, entreprises, services publics). */
export function ContactInboxPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const open = params.get('id');
  const [filter, setFilter] = useState<Filter>('todo');
  const [service, setService] = useState('');
  const q = useQuery(async () => unwrap(await supabase.rpc('contact_inbox')) as InboxThread[], []);
  const services = useMemo(() => [...new Map((q.data ?? []).filter((t) => t.service_id).map((t) => [t.service_id!, t.service!])).entries()], [q.data]);
  const current = q.data?.find((t) => t.id === open);
  const select = (id: string | null) => setParams(id ? { id } : {});
  return (
    <>
      <PageHeader eyebrow="Contact" title="Messages de contact" subtitle="Messages des citoyens, entreprises et services publics. Les demandes de rendez-vous sont dans « Demandes des citoyens »." />
      {open && current ? (
        <div className="space-y-2">
          {!current.assigned_name && <Button size="sm" variant="secondary" onClick={async () => {
            try { unwrap(await supabase.rpc('contact_take', { p_thread: current.id })); toast('success', 'Échange pris en charge'); await q.reload(); }
            catch (e) { toast('danger', errorMessage(e)); }
          }}><Hand /> Prendre en charge</Button>}
          <ContactThread id={current.id} staff status={current.status} onBack={() => select(null)} onChanged={() => q.reload()}
            title={current.subject}
            subtitle={`${current.ref} · ${KIND_LABEL[current.as_kind]} : ${current.requester_label}${current.as_kind !== 'citoyen' ? ` (${current.requester_name})` : ''}${current.discord_username ? ` · @${current.discord_username}` : ''} → ${current.service ?? 'Accueil'}${current.assigned_name ? ` · suivi par ${current.assigned_name}` : ''}`} />
        </div>
      ) : (<>
        <div className="mb-4 flex flex-wrap items-end gap-2">
          {([['todo', 'À traiter'], ['all', 'Tous'], ['clos', 'Clos']] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}
              className={`rounded-full border px-3 py-1 text-sm ${filter === k ? 'border-primary bg-primary text-primary-ink' : 'border-border hover:bg-surface-2'}`}>
              {l}{k === 'todo' && q.data ? ` (${q.data.filter((t) => t.status === 'attente').length})` : ''}</button>))}
          {services.length > 0 && <div className="ml-auto w-56"><SelectField label="Service" value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Tous</option><option value="-">Accueil (sans service)</option>{services.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</SelectField></div>}
        </div>
        <AsyncView state={q}>{(all) => {
          const items = all.filter((t) => (filter === 'todo' ? t.status === 'attente' : filter === 'clos' ? t.status === 'clos' : true)
            && (!service || (service === '-' ? !t.service_id : t.service_id === service)));
          if (!items.length) return <EmptyState icon={<Inbox />} title={filter === 'todo' ? 'Aucun message à traiter' : 'Aucun message'}>Les messages envoyés depuis l’espace Contact apparaissent ici.</EmptyState>;
          return (
            <ul className="space-y-2">{items.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => select(t.id)}
                  className={`flex w-full flex-wrap items-center gap-2 rounded-xl border bg-surface p-3 text-left shadow-sm hover:bg-surface-2 ${t.unread ? 'border-primary' : 'border-border'}`}>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-medium">{t.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Non lu" />}<span className="truncate">{t.subject}</span></span>
                    <span className="block truncate text-xs text-muted">{KIND_LABEL[t.as_kind]} : {t.requester_label} → {t.service ?? 'Accueil'} · {t.messages} message(s) · {formatDateTime(t.last_message_at)}{t.assigned_name ? ` · ${t.assigned_name}` : ''}</span>
                  </span>
                  <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].staff}</Badge>
                </button>
              </li>))}</ul>);
        }}</AsyncView>
      </>)}
    </>
  );
}
