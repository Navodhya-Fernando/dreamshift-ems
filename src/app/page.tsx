import Link from 'next/link';
import type { Metadata } from 'next';
import Icon from '@/components/ui/Icon';
import { requireUserId } from '@/lib/work/session';
import { getInbox, getMyWork } from '@/lib/work/mine';
import { daysUntil, formatDuration, isOverdue } from '@/lib/work/metrics';
import type { InboxItem, MyTask } from '@/lib/work/types';
import { Due, Kpi, PriorityFlag, StatusPill } from '@/components/work/ui';
import Greeting from '@/components/work/Greeting';
import { colorFor } from '@/components/ui/Avatar';

export const metadata: Metadata = { title: 'Home · DreamShift EMS' };

const INBOX_ICON: Record<InboxItem['type'], 'tasks' | 'chat' | 'clock' | 'info'> = { assignment: 'tasks', mention: 'chat', deadline: 'clock', system: 'info' };

function TaskLine({ t }: { t: MyTask }) {
  return (
    <Link href={`/tasks?task=${t.id}`} className="w-row w-hrow">
      <span className="w-dot" style={{ background: colorFor(t.workspaceName || t.projectName) }} aria-hidden="true" />
      <span className="t"><b>{t.title}</b><small>{t.projectName}</small></span>
      {t.priority !== 'MEDIUM' && <PriorityFlag priority={t.priority} />}
      <StatusPill status={t.status} />
      <span style={{ width: 88, textAlign: 'right', flex: 'none' }}><Due date={t.dueDate} status={t.status} /></span>
    </Link>
  );
}

function ago(iso: string) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m`;
  if (m < 1440) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}

export default async function HomePage() {
  const userId = await requireUserId();
  const [work, inbox] = await Promise.all([getMyWork(userId), getInbox(userId, 6)]);
  const now = new Date();
  const overdue = work.open.filter(t => isOverdue(t, now));
  const today = work.open.filter(t => t.dueDate && daysUntil(t.dueDate, now) === 0);
  const doing = work.open.filter(t => t.status === 'IN_PROGRESS' && !overdue.includes(t) && !today.includes(t));
  const week = work.open.filter(t => { const d = daysUntil(t.dueDate, now); return d !== null && d >= 1 && d <= 7; })
    .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
  const focus = [...overdue, ...today, ...doing].slice(0, 9);
  const doneWeek = work.done.filter(t => (t.endDate || t.updatedAt) && now.getTime() - Date.parse((t.endDate || t.updatedAt)!) < 7 * 86_400_000).length;
  const unread = inbox.filter(n => !n.isRead).length;

  const byProject = new Map<string, { name: string; ws: string; open: number; late: number }>();
  for (const t of work.open) {
    const e = byProject.get(t.projectId) || { name: t.projectName, ws: t.workspaceName, open: 0, late: 0 };
    e.open++; if (isOverdue(t, now)) e.late++;
    byProject.set(t.projectId, e);
  }
  const projects = [...byProject.entries()].sort((a, b) => b[1].open - a[1].open).slice(0, 6);

  const summary = work.open.length === 0 ? 'Nothing open. Nice.'
    : `${work.open.length} open task${work.open.length === 1 ? '' : 's'}${today.length ? `, ${today.length} due today` : ''}${overdue.length ? `, ${overdue.length} overdue` : ''}`;

  return (
    <div className="page-wrapper">
      <div className="w-hd">
        <Greeting name={(work.me?.name || 'there').split(' ')[0]} summary={summary} />
        <div className="act">
          <Link href="/tasks" className="btn">My tasks</Link>
          <Link href="/tasks?new=1" className="btn btn-primary"><Icon name="plus" size={16} />New task</Link>
        </div>
      </div>

      <div className="w-grid w-g4" style={{ marginBottom: 18 }}>
        <Kpi label="Open tasks" value={work.open.length} note={`${doing.length + today.filter(t => t.status === 'IN_PROGRESS').length} in progress`} />
        <Kpi label="Due this week" value={today.length + week.length} note={`${today.length} today`} />
        <Kpi label="Overdue" value={overdue.length} tone={overdue.length ? 'late' : undefined} note={overdue.length ? 'Needs attention first' : 'All on time'} />
        <Kpi label="Logged this week" value={formatDuration(work.loggedThisWeek)} note={`${formatDuration(work.loggedToday)} today · ${doneWeek} done`} />
      </div>

      <div className="w-split w-split-wide">
        <section className="w-card">
          <div className="w-ch"><h2>Focus</h2><span className="w-due">Overdue, due today and in progress</span><div className="r"><Link href="/tasks" className="btn btn-ghost">View all</Link></div></div>
          {focus.length ? focus.map(t => <TaskLine key={t.id} t={t} />) : <div className="w-empty"><b>You’re clear for today</b>Nothing overdue, due today or in progress.</div>}
        </section>

        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          <section className="w-card">
            <div className="w-ch"><h2>Inbox</h2>{unread > 0 && <span className="w-tag" style={{ background: 'var(--acc-soft)', color: 'var(--acc-ink)' }}>{unread} new</span>}<div className="r"><Link href="/notifications" className="btn btn-ghost">Open</Link></div></div>
            {inbox.length ? inbox.slice(0, 5).map(n => (
              <Link key={n.id} href={n.link || '/notifications'} className="w-row">
                <span className="w-ib" data-type={n.type}><Icon name={INBOX_ICON[n.type]} size={15} /></span>
                <span className="t"><b style={n.isRead ? { fontWeight: 500, color: 'var(--ink2)' } : undefined}>{n.title}</b><small>{n.message}</small></span>
                <span className="w-due" style={{ flex: 'none' }}>{ago(n.createdAt)}</span>
                {!n.isRead && <span className="w-unread" aria-label="Unread" />}
              </Link>
            )) : <div className="w-empty">No notifications yet.</div>}
          </section>

          <section className="w-card">
            <div className="w-ch"><h2>Coming up</h2><span className="w-due">Next 7 days</span></div>
            {week.length ? week.slice(0, 6).map(t => <TaskLine key={t.id} t={t} />) : <div className="w-empty">Nothing due in the next 7 days.</div>}
          </section>
        </div>
      </div>

      {projects.length > 0 && (
        <section className="w-sec">
          <h2 className="w-h2">Where your work is</h2>
          <div className="w-grid w-g3">
            {projects.map(([id, p]) => (
              <Link key={id} href={`/projects/${id}`} className="w-card p w-proj">
                <span className="w-dot" style={{ background: colorFor(p.ws || p.name) }} aria-hidden="true" />
                <span style={{ minWidth: 0, flex: 1 }}><b>{p.name}</b><small>{p.ws}</small></span>
                <span className="num" style={{ textAlign: 'right' }}><b>{p.open}</b><small>{p.late ? <span style={{ color: 'var(--red)' }}>{p.late} late</span> : 'open'}</small></span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
