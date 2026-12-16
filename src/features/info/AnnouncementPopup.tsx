import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/auth/AuthProvider';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { formatDate } from '@/lib/format';
import { Attachments, KIND_LABEL, RichText, type Announcement, type AnnouncementFile } from './api';

/** Fenêtres « à la prochaine connexion » : affichées une par une jusqu'à « J'ai lu ». */
export function AnnouncementPopup() {
  const { profile, companies, associations, budgetAccounts } = useAuth();
  const location = useLocation();
  const [queue, setQueue] = useState<Announcement[]>([]);
  const [files, setFiles] = useState<AnnouncementFile[]>([]);
  const [busy, setBusy] = useState(false);
  const eligible = !!profile && (profile.status === 'approved' || companies.length > 0 || associations.length > 0 || budgetAccounts.length > 0);

  useEffect(() => {
    if (!eligible) return;
    let off = false;
    supabase.rpc('announcements_popup').then(({ data }) => { if (!off && data) setQueue(data as Announcement[]); });
    return () => { off = true; };
  }, [eligible, profile?.id]);

  const current = queue[0];
  useEffect(() => {
    setFiles([]);
    if (!current) return;
    supabase.from('announcement_files').select('*').eq('announcement_id', current.id).order('sort_order').then(({ data }) => setFiles((data ?? []) as AnnouncementFile[]));
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Ouverte depuis la page de l'information elle-même : inutile de l'afficher en plus.
  if (!current || location.pathname === `/informations/${current.id}`) return null;
  const next = async () => {
    setBusy(true);
    await supabase.rpc('announcement_mark_read', { p_id: current.id });
    setBusy(false);
    setQueue((q) => q.slice(1));
  };
  return (
    <Modal open size="lg" title={KIND_LABEL[current.kind]} onClose={() => setQueue((q) => q.slice(1))} footer={<>
      {queue.length > 1 && <span className="mr-auto text-xs text-muted">{queue.length - 1} autre(s) à lire</span>}
      <Button loading={busy} onClick={next}>J’ai lu</Button></>}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="rounded-full bg-primary-soft p-2 text-primary"><Megaphone className="h-5 w-5" /></span>
          <div>
            <h2 className="text-lg font-semibold">{current.title}</h2>
            <p className="text-xs text-muted">{current.author_name ?? 'Administration'} · {formatDate(current.published_at)}</p>
          </div>
        </div>
        {current.body.trim() && <RichText text={current.body} />}
        <Attachments files={files} />
      </div>
    </Modal>
  );
}
