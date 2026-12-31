import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { deviceLabel } from '@/lib/push';
import { pageLabel } from '@/lib/pageLabel';

const EVERY_MS = 60_000;

/** Signale la présence (page en cours, appareil) toutes les 60 s tant que le site est affiché. */
export function usePresence() {
  const { pathname } = useLocation();
  useEffect(() => {
    let stopped = false;
    const ping = (visible = document.visibilityState === 'visible') => {
      if (stopped) return;
      void supabase.rpc('presence_ping', { p_path: pathname, p_label: pageLabel(pathname), p_device: deviceLabel(), p_visible: visible })
        .then(() => undefined, () => undefined);
    };
    ping();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') ping(true); }, EVERY_MS);
    const onVisibility = () => ping();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, [pathname]);
}
