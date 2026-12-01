"use client";
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { enqueue, queueRule, queuedResponse, replay } from '@/lib/offline';
import { toastError, toastInfo, toastSuccess } from '@/lib/toast';

const WARM = ['/', '/tasks', '/notifications', '/time', '/calendar', '/projects', '/workspaces', '/messages'];

/**
 * Makes edits work offline: supported changes made without a connection are queued on this device and sent
 * when it returns. Also saves the main pages once a day so they open offline even before you visit them.
 */
export default function OfflineSync() {
  const router = useRouter();

  useEffect(() => {
    const original = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const label = url.origin === location.origin && method !== 'GET' ? queueRule(url.pathname, method) : null;
      if (!label) return original(input, init);
      const body = typeof init?.body === 'string' ? init.body : null;
      const save = async () => {
        await enqueue({ url: url.pathname + url.search, method, body, queuedAt: Date.now(), label });
        toastInfo('Saved on this device. It will sync when you are back online.');
        return queuedResponse(url.pathname, body);
      };
      if (!navigator.onLine) return save();
      try { return await original(input, init); }
      catch (e) { if (!navigator.onLine) return save(); throw e; }
    };

    let syncing = false;
    const sync = async () => {
      if (syncing || !navigator.onLine) return;
      syncing = true;
      try {
        const { sent, failed } = await replay(original);
        if (sent) {
          if (failed.length) toastError(`${failed.length} offline change${failed.length === 1 ? '' : 's'} could not be applied (${[...new Set(failed)].join(', ')}). Someone may have changed the same item.`);
          else toastSuccess(`${sent} offline change${sent === 1 ? '' : 's'} synced`);
          window.dispatchEvent(new Event('dreamshift:refresh-all'));
          router.refresh();
        }
      } finally { syncing = false; }
    };
    window.addEventListener('online', sync);
    const t = window.setTimeout(sync, 1500);

    // Save the main pages for offline use, at most once a day per device.
    const warm = window.setTimeout(() => {
      try {
        const key = 'ems-warmed';
        if (!navigator.onLine || !navigator.serviceWorker?.controller || localStorage.getItem(key) === new Date().toDateString()) return;
        localStorage.setItem(key, new Date().toDateString());
        WARM.filter(p => p !== location.pathname).reduce((chain, p) => chain.then(() => original(p, { headers: { Accept: 'text/html' }, credentials: 'same-origin' }).then(() => undefined).catch(() => undefined)), Promise.resolve());
      } catch { /* storage unavailable */ }
    }, 8000);

    return () => { window.fetch = original; window.removeEventListener('online', sync); window.clearTimeout(t); window.clearTimeout(warm); };
  }, [router]);

  return null;
}
