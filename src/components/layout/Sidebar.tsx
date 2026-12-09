"use client";
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession, signOut } from 'next-auth/react';
import { roleAllows } from '@/lib/roles';
import { useCachedApi } from '@/lib/useCachedApi';
import { useOnline } from '@/lib/useOnline';
import { clearOfflineData, onOutboxChange, pendingChanges } from '@/lib/offline';
import { useEffect, useState } from 'react';
import Icon, { type IconName } from '@/components/ui/Icon';
import Avatar, { colorFor } from '@/components/ui/Avatar';
import ThemeToggle from '@/components/theme/ThemeToggle';

type NavItem = { label: string; path: string; icon: IconName; admin?: boolean };
const GROUPS: Array<{ label: string; items: NavItem[] }> = [
  { label: 'Workspace', items: [
    { label: 'Home', path: '/', icon: 'home' },
    { label: 'My tasks', path: '/tasks', icon: 'tasks' },
    { label: 'Inbox', path: '/notifications', icon: 'inbox' },
    { label: 'Calendar', path: '/calendar', icon: 'calendar' },
    { label: 'Timesheet', path: '/time', icon: 'clock' },
    { label: 'Messages', path: '/messages', icon: 'chat' },
  ] },
  { label: 'Manage', items: [
    { label: 'Workspaces', path: '/workspaces', icon: 'workspaces' },
    { label: 'Projects', path: '/projects', icon: 'folder' },
    { label: 'Analytics', path: '/analytics', icon: 'analytics' },
    { label: 'Administration', path: '/admin/monitoring', icon: 'admin', admin: true },
    { label: 'Settings', path: '/settings', icon: 'settings' },
  ] },
];
const ROLE_LABEL: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Company admin', WORKSPACE_ADMIN: 'Workspace admin', EMPLOYEE: 'Employee' };

type WorkspaceLite = { id: string; name: string; projectsCount: number };

// ITSM entries appear only when ENABLE_ITSM is on; "Engineering" only for ITSM staff (checked server-side too).
function withItsm(groups: typeof GROUPS, enabled: boolean, staff: boolean) {
  if (!enabled) return groups;
  return groups.map(g => g.label === 'Workspace'
    ? { ...g, items: [...g.items, { label: 'Requests', path: '/requests', icon: 'help' as IconName }, { label: 'Help', path: '/help', icon: 'info' as IconName }, ...(staff ? [{ label: 'Engineering', path: '/itsm', icon: 'board' as IconName }] : [])] }
    : g);
}
function useItsmStaff(enabled: boolean) {
  const { data } = useCachedApi<{ is_staff: boolean }>({ cacheKey: 'itsm:me', initialData: { is_staff: false }, enabled, ttlMs: 300_000,
    fetcher: async () => { const r = await fetch('/api/itsm/admin/me', { cache: 'no-store' }); if (!r.ok) return { is_staff: false }; const d = await r.json(); return { is_staff: Boolean(d?.is_staff) }; } });
  return enabled && data.is_staff;
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const payload = await response.json();
  if (!response.ok || !payload.success) throw new Error(payload.error || 'Request failed');
  return payload.data as T;
}

export default function Sidebar({ onNavigate, unread, itsm = false }: { onNavigate?: () => void; unread: number; itsm?: boolean }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const online = useOnline();
  const [pending, setPending] = useState(0);
  useEffect(() => { const load = () => { pendingChanges().then(l => setPending(l.length)).catch(() => {}); }; load(); const off = onOutboxChange(load); window.addEventListener('online', load); return () => { off(); window.removeEventListener('online', load); }; }, []);
  const itsmStaff = useItsmStaff(itsm);
  const canAdmin = Boolean(session?.user?.role && roleAllows('PLATFORM', session.user.role, 'company.monitor'));
  const { data: workspaces } = useCachedApi<WorkspaceLite[]>({ cacheKey: 'nav:workspaces', initialData: [], fetcher: () => getJson('/api/sidebar?lite=1'), ttlMs: 120_000 });

  const isActive = (path: string) => path === '/' ? pathname === '/'
    : path === '/admin/monitoring' ? pathname.startsWith('/admin')
    : path === '/workspaces' ? pathname.startsWith('/workspaces') || pathname.startsWith('/projects/workspace/')
    : path === '/projects' ? pathname.startsWith('/projects') && !pathname.startsWith('/projects/workspace/')
    : pathname === path || pathname.startsWith(path + '/');

  const logout = async () => {
    try {
      const reg = await navigator.serviceWorker?.getRegistration('/');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/notifications/devices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'disable', endpoint: sub.endpoint }), signal: AbortSignal.timeout(3000) });
        await sub.unsubscribe();
      }
    } catch { /* best effort */ }
    await clearOfflineData();
    await signOut();
  };

  return (
    <aside className="ds-sb" id="ems-navigation" aria-label="Sidebar">
      <Link href="/" className="ds-org" onClick={onNavigate}>
        <Logo />
        <span><b>DreamShift</b><small>Team workspace</small></span>
      </Link>
      <button type="button" className="ds-srch" onClick={() => window.dispatchEvent(new Event('dreamshift:open-search'))}>
        <Icon name="search" size={15} /><span>Search or jump to</span><kbd>⌘K</kbd>
      </button>

      {withItsm(GROUPS, itsm, itsmStaff).map(group => (
        <div key={group.label}>
          <div className="ds-navh">{group.label}</div>
          <nav className="ds-nav" aria-label={group.label}>
            {group.items.filter(item => !item.admin || canAdmin).map(item => (
              <Link key={item.path} href={item.path} onClick={onNavigate} aria-current={isActive(item.path) ? 'page' : undefined}>
                <Icon name={item.icon} size={19} />
                <span className="nm">{item.label}</span>
                {item.path === '/notifications' && unread > 0 && <span className="bd">{unread > 99 ? '99+' : unread}</span>}
              </Link>
            ))}
          </nav>
        </div>
      ))}

      {workspaces.length > 0 && <>
        <div className="ds-navh">Workspaces</div>
        <nav className="ds-nav" aria-label="Your workspaces">
          {workspaces.map(ws => {
            const href = `/projects/workspace/${ws.id}`;
            return (
              <Link key={ws.id} href={href} onClick={onNavigate} aria-current={pathname === href ? 'page' : undefined}>
                <span className="dot" style={{ background: colorFor(ws.name) }} />
                <span className="nm">{ws.name}</span>
                <span className="ct">{ws.projectsCount}</span>
              </Link>
            );
          })}
        </nav>
      </>}

      <div className="ds-sbf">
        <div className={`ds-net ${online ? '' : 'off'}`} role="status"><i />{online ? (pending ? `Online · syncing ${pending} change${pending === 1 ? '' : 's'}` : 'Online · synced') : pending ? `Offline · ${pending} change${pending === 1 ? '' : 's'} waiting` : 'Offline · showing saved data'}</div>
        <div className="ds-me">
          <Link href="/profile" onClick={onNavigate}><Avatar name={session?.user?.name} seed={session?.user?.email} size="md" /></Link>
          <Link href="/profile" className="nm" onClick={onNavigate}><b>{session?.user?.name || 'Signed in'}</b><small>{ROLE_LABEL[session?.user?.role || ''] || 'Member'}</small></Link>
          <button type="button" className="ds-ib" onClick={() => void logout()} aria-label="Sign out" title="Sign out"><Icon name="logout" /></button>
        </div>
        <div style={{ paddingLeft: 8 }}><ThemeToggle /></div>
      </div>
    </aside>
  );
}

export function Logo({ size = 32 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element -- tiny static brand mark, no optimisation needed
  return <img src="/brand/logo-128.png" srcSet="/brand/logo-128.png 1x, /brand/logo-256.png 2x" width={size} height={size} alt="DreamShift" style={{ flex: 'none', borderRadius: '50%', display: 'block' }} />;
}
