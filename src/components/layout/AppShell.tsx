"use client";
import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import TimerProvider from './TimerProvider';
import IdleWatcher from '@/components/time/IdleWatcher';
import OfflineSync from './OfflineSync';
import ShellTopbar from './ShellTopbar';
import ToastViewport from '@/components/ui/ToastViewport';
import { useCachedApi } from '@/lib/useCachedApi';

type NotificationSummary = { unreadCount: number };

export default function AppShell({ children, features }: { children: React.ReactNode; features?: { itsm?: boolean } }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data: notifications, refresh } = useCachedApi<NotificationSummary>({
    cacheKey: 'notifications:count',
    initialData: { unreadCount: 0 },
    enabled: !pathname.startsWith('/auth'),
    ttlMs: 30_000,
    fetcher: async () => {
      const response = await fetch('/api/notifications?limit=1', { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.error || 'Failed to load notifications');
      return { unreadCount: Number(payload.data?.unreadCount || 0) };
    },
  });
  const refreshCount = useCallback(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const update = () => { if (!document.hidden) refreshCount(); };
    const id = window.setInterval(update, 30_000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', update); };
  }, [refreshCount]);


  if (pathname.startsWith('/auth')) return <>{children}<ToastViewport /></>;
  const unread = notifications.unreadCount;
  return (
    <TimerProvider>
      <div className={`app-container ${open ? 'nav-open' : ''}`} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
        <button type="button" className="shell-overlay" aria-label="Close navigation" tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
        <Sidebar onNavigate={() => setOpen(false)} unread={unread} itsm={Boolean(features?.itsm)} />
        <div className="main-content">
          <ShellTopbar onToggleNav={() => setOpen(v => !v)} navOpen={open} unread={unread} onNotificationsChange={refreshCount} />
          <main className="ds-view" id="main">{children}</main>
        </div>
        <ToastViewport />
        <IdleWatcher />
        <OfflineSync />
      </div>
    </TimerProvider>
  );
}
