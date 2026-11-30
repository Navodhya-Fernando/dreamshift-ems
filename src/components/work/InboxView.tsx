"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/ui/Icon';
import type { InboxItem } from '@/lib/work/types';
import { toastError } from '@/lib/toast';

const TABS = [['all', 'All'], ['unread', 'Unread'], ['mention', 'Mentions'], ['assignment', 'Assigned'], ['deadline', 'Deadlines']] as const;
const ICON: Record<InboxItem['type'], 'tasks' | 'chat' | 'clock' | 'info'> = { assignment: 'tasks', mention: 'chat', deadline: 'clock', system: 'info' };

function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date();
  const days = Math.round((new Date(t.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 7 ? d.toLocaleDateString(undefined, { weekday: 'long' }) : d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
}
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

async function markRead(body: Record<string, unknown>) {
  const r = await fetch('/api/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('Could not update notifications');
  window.dispatchEvent(new Event('dreamshift:refresh-all'));
}

export default function InboxView({ initial }: { initial: InboxItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [tab, setTab] = useState<typeof TABS[number][0]>('all');
  const [busy, setBusy] = useState(false);
  const [end, setEnd] = useState(initial.length < 50);
  const unread = items.filter(i => !i.isRead).length;
  const shown = items.filter(i => tab === 'all' || (tab === 'unread' ? !i.isRead : i.type === tab));
  const groups: [string, InboxItem[]][] = [];
  for (const i of shown) { const k = dayLabel(i.createdAt); const g = groups.find(x => x[0] === k); if (g) g[1].push(i); else groups.push([k, [i]]); }

  const open = async (i: InboxItem) => {
    if (!i.isRead) { setItems(l => l.map(x => (x.id === i.id ? { ...x, isRead: true } : x))); markRead({ notificationId: i.id }).catch(() => {}); }
    if (i.link) router.push(i.link);
  };

  return <>
    <div className="w-hd">
      <div><h1>Inbox</h1><p>{unread ? `${unread} unread` : 'You’re all caught up'} · assignments, mentions and deadline reminders</p></div>
      <div className="act">
        <a href="/settings/notifications" className="btn"><Icon name="settings" size={16} />Notification settings</a>
        <button type="button" className="btn" disabled={!unread || busy} onClick={async () => {
          setBusy(true); const before = items;
          setItems(l => l.map(x => ({ ...x, isRead: true })));
          try { await markRead({ markAll: true }); } catch (e) { setItems(before); toastError(e instanceof Error ? e.message : 'Could not update'); } finally { setBusy(false); }
        }}><Icon name="check" size={16} />Mark all read</button>
      </div>
    </div>
    <div className="w-tabs" role="tablist" aria-label="Filter notifications">
      {TABS.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}{k === 'unread' && unread > 0 && <span className="w-tag" style={{ height: 18 }}>{unread}</span>}</button>)}
    </div>
    {groups.length === 0 ? <div className="w-card w-empty"><b>Nothing here</b>{tab === 'all' ? 'New assignments, @mentions and due-date reminders will appear here.' : 'No notifications of this kind.'}</div> : (
      <div style={{ display: 'grid', gap: 16 }}>
        {groups.map(([day, list]) => (
          <section key={day} className="w-card">
            <div className="w-ch"><h2>{day}</h2></div>
            {list.map(i => (
              <button key={i.id} type="button" className="w-row w-inb" onClick={() => void open(i)}>
                <span className="w-ib" data-type={i.type}><Icon name={ICON[i.type]} size={15} /></span>
                <span className="t"><b style={i.isRead ? { fontWeight: 500, color: 'var(--ink2)' } : undefined}>{i.title}</b><span className="msg">{i.message}</span></span>
                <span className="w-due" style={{ flex: 'none' }}>{time(i.createdAt)}</span>
                <span className={i.isRead ? 'w-unread off' : 'w-unread'} aria-label={i.isRead ? undefined : 'Unread'} />
              </button>
            ))}
          </section>
        ))}
        {!end && <div style={{ textAlign: 'center' }}><button type="button" className="btn" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const r = await fetch(`/api/notifications?limit=50&before=${encodeURIComponent(items[items.length - 1].createdAt)}`);
            const j = await r.json();
            const more: InboxItem[] = (j.data?.items || []).map((n: InboxItem & { createdAt: string }) => ({ ...n, createdAt: new Date(n.createdAt).toISOString() }));
            setItems(l => [...l, ...more]); if (more.length < 50) setEnd(true);
          } catch { toastError('Could not load older notifications'); } finally { setBusy(false); }
        }}>{busy ? 'Loading…' : 'Load older'}</button></div>}
      </div>
    )}
  </>;
}
