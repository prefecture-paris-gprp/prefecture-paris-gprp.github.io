import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Notification } from '@/types/db';
import { useAuth } from '@/auth/AuthProvider';

/** Notifications de l'utilisateur, synchronisées en temps réel (RLS appliquée
 *  par Realtime) avec rafraîchissement de secours périodique. */
export function useNotifications(limit = 50) {
  const { session, userId } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!session) return;
    const { data, error: e } = await supabase.from('notifications').select('*')
      .order('created_at', { ascending: false }).limit(limit);
    if (e) setError(e.message); else { setItems(data as Notification[]); setError(null); }
    setLoading(false);
  }, [session, limit]);

  useEffect(() => {
    void load();
    if (!session) return;
    const ch = supabase.channel(`notif-${userId ?? session.user.id}-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId ?? session.user.id}` },
        () => void load())
      .subscribe();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { void supabase.removeChannel(ch); window.clearInterval(t); };
  }, [load, session, userId]);

  const mark = useCallback(async (ids: string[] | null, read: boolean) => {
    const { error: e } = await supabase.rpc('mark_notifications', { p_ids: ids, p_read: read });
    if (e) throw e;
    await load();
  }, [load]);

  const clear = useCallback(async (onlyRead: boolean) => {
    const { error: e } = await supabase.rpc('notifications_clear', { p_only_read: onlyRead });
    if (e) throw e;
    await load();
  }, [load]);

  return { items, unread: items.filter((n) => !n.read_at).length, error, loading, reload: load, mark, clear };
}
