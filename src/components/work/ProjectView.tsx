"use client";
import { useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useSession } from 'next-auth/react';
import Icon from '@/components/ui/Icon';
import Avatar from '@/components/ui/Avatar';
import DiscussionThread from '@/components/ui/DiscussionThread';
import { formatDuration, isDoneStatus, isOverdue, shortDate } from '@/lib/work/metrics';
import type { Person, ProjectDetail, StatusOption, TaskItem } from '@/lib/work/types';
import { toastError } from '@/lib/toast';
import { Due, People, PriorityFlag } from './ui';
import TaskPanel from './TaskPanel';
import { createTask, updateTask } from './taskApi';

type View = 'board' | 'list' | 'timeline' | 'workload' | 'discussion';
const VIEWS: { key: View; label: string; icon: 'board' | 'list' | 'timeline' | 'workload' | 'discussion' }[] = [
  { key: 'board', label: 'Board', icon: 'board' }, { key: 'list', label: 'List', icon: 'list' }, { key: 'timeline', label: 'Timeline', icon: 'timeline' },
  { key: 'workload', label: 'Workload', icon: 'workload' }, { key: 'discussion', label: 'Discussion', icon: 'discussion' },
];
const STATUS_COLOR: Record<string, string> = { TODO: 'var(--gray)', IN_PROGRESS: 'var(--acc)', IN_REVIEW: 'var(--purple)', BLOCKED: 'var(--red)', DONE: 'var(--green)' };
export const colorOf = (status: string) => STATUS_COLOR[status] || 'var(--orange)';
const PRIORITY_RANK = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

export default function ProjectView({ data }: { data: ProjectDetail }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const me = useSession().data?.user?.id;
  const statuses = data.project.taskStatuses;
  const people = data.people;
  const byId = useMemo(() => new Map(people.map(p => [p.id, p])), [people]);

  // Server data is the source of truth; local state carries optimistic edits until the next refresh.
  const [prevInitial, setPrevInitial] = useState(data.tasks);
  const [tasks, setTasks] = useState(data.tasks);
  if (data.tasks !== prevInitial) { setPrevInitial(data.tasks); setTasks(data.tasks); }

  const view = (VIEWS.some(v => v.key === search.get('view')) ? search.get('view') : 'board') as View;
  const openId = search.get('task');
  const [q, setQ] = useState('');
  const [who, setWho] = useState('all');
  const [pri, setPri] = useState('all');

  const setParam = useCallback((key: string, value: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value); else next.delete(key);
    const qs = next.toString();
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  }, [pathname]);
  const closePanel = useCallback(() => setParam('task', null), [setParam]);

  const patch = useCallback(async (id: string, changes: Partial<TaskItem>, body: Record<string, unknown>) => {
    let original: TaskItem | undefined;
    setTasks(ts => ts.map(t => { if (t.id !== id) return t; original = t; return { ...t, ...changes, updatedAt: new Date().toISOString() }; }));
    try { await updateTask(id, body); return true; }
    catch (e) {
      // Roll back only this task so other in-flight edits survive.
      setTasks(ts => ts.map(t => (t.id === id && original ? original : t)));
      toastError(e instanceof Error ? e.message : 'Could not save that change');
      return false;
    }
  }, []);

  const add = useCallback(async (title: string, status: string) => {
    try {
      const t = await createTask(data.project.id, { title, status, assigneeIds: me ? [me] : undefined });
      setTasks(ts => [t, ...ts]);
      router.refresh();
    } catch (e) { toastError(e instanceof Error ? e.message : 'Could not create the task'); }
  }, [data.project.id, me, router]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return tasks.filter(t =>
      (!needle || t.title.toLowerCase().includes(needle)) &&
      (who === 'all' || (who === 'none' ? t.assigneeIds.length === 0 : t.assigneeIds.includes(who === 'me' ? me || '' : who))) &&
      (pri === 'all' || t.priority === pri));
  }, [tasks, q, who, pri, me]);

  const open = openId ? tasks.find(t => t.id === openId) : undefined;
  const assignedPeople = useMemo(() => {
    const ids = new Set(tasks.flatMap(t => t.assigneeIds));
    return people.filter(p => ids.has(p.id));
  }, [tasks, people]);
  const filtering = q || who !== 'all' || pri !== 'all';

  return <>
    <div className="w-tabs" role="tablist" aria-label="Project views">
      {VIEWS.map(v => (
        <button key={v.key} role="tab" aria-selected={view === v.key} onClick={() => setParam('view', v.key === 'board' ? null : v.key)}>
          <Icon name={v.icon} size={16} />{v.label}
        </button>
      ))}
    </div>

    {view !== 'discussion' && view !== 'workload' && (
      <div className="w-tools">
        <input className="w-search" type="search" placeholder="Filter tasks" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter tasks by title" />
        <select className="w-select" value={who} onChange={e => setWho(e.target.value)} aria-label="Assignee">
          <option value="all">Everyone</option>
          {me && <option value="me">Assigned to me</option>}
          <option value="none">Unassigned</option>
          {assignedPeople.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="w-select" value={pri} onChange={e => setPri(e.target.value)} aria-label="Priority">
          <option value="all">Any priority</option>
          <option value="URGENT">Urgent</option><option value="HIGH">High</option><option value="MEDIUM">Normal</option><option value="LOW">Low</option>
        </select>
        {filtering && <button type="button" className="btn btn-ghost" onClick={() => { setQ(''); setWho('all'); setPri('all'); }}>Clear</button>}
        <span className="sum">{filtered.length === tasks.length ? `${tasks.length} task${tasks.length === 1 ? '' : 's'}` : `${filtered.length} of ${tasks.length} tasks`}</span>
      </div>
    )}

    {view === 'board' && <Board tasks={filtered} statuses={statuses} people={byId} onOpen={id => setParam('task', id)} onMove={(id, status) => void patch(id, { status }, isDoneStatus(status) ? { status } : { status, endDate: null })} onAdd={add} />}
    {view === 'list' && <List tasks={filtered} statuses={statuses} people={byId} onOpen={id => setParam('task', id)} onPatch={patch} onAdd={title => add(title, statuses[0]?.key || 'TODO')} />}
    {view === 'timeline' && <Timeline tasks={filtered} statuses={statuses} onOpen={id => setParam('task', id)} />}
    {view === 'workload' && <Workload tasks={tasks} statuses={statuses} people={people} />}
    {view === 'discussion' && <section className="w-card p"><DiscussionThread title="Project discussion" endpoint={`/api/projects/${data.project.id}/comments`} showTaskPicker emptyMessage="No discussion yet. Start a thread for decisions, links and updates." /></section>}

    {open && (
      <TaskPanel key={open.id} task={open} projectName={data.project.name} statuses={statuses} people={people}
        onPatch={(changes, body) => patch(open.id, changes, body)} onClose={closePanel}
        onRemoved={() => { setTasks(ts => ts.filter(t => t.id !== open.id)); closePanel(); router.refresh(); }}
        onDuplicated={() => router.refresh()} />
    )}
  </>;
}

/* ---------- Board ---------- */
export function Board({ tasks, statuses, people, onOpen, onMove, onAdd, subtitle }: { tasks: TaskItem[]; statuses: StatusOption[]; people: Map<string, Person>; onOpen: (id: string) => void; onMove: (id: string, status: string) => void; onAdd?: (title: string, status: string) => Promise<void>; subtitle?: (t: TaskItem) => string }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="w-board">
      {statuses.map(s => {
        const col = tasks.filter(t => t.status === s.key);
        return (
          <section key={s.key} className={`w-col${over === s.key ? ' over' : ''}`} aria-label={`${s.label}, ${col.length} tasks`}
            onDragOver={e => { if (drag) { e.preventDefault(); setOver(s.key); } }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={e => { e.preventDefault(); const t = tasks.find(x => x.id === drag); if (t && t.status !== s.key) onMove(t.id, s.key); setDrag(null); setOver(null); }}>
            <div className="w-colh"><span className="w-dot" style={{ background: colorOf(s.key) }} />{s.label}<span className="n">{col.length}</span></div>
            {col.map(t => (
              <article key={t.id} className={`w-tc${drag === t.id ? ' drag' : ''}`} draggable tabIndex={0} role="button" aria-label={`${t.title}. ${s.label}. Open details`}
                onDragStart={e => { setDrag(t.id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDrag(null); setOver(null); }}
                onClick={() => onOpen(t.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(t.id); } }}>
                <div className="tt">{t.title}</div>
                {subtitle && <div className="w-due" style={{ marginTop: -4 }}>{subtitle(t)}</div>}
                {(t.priority !== 'MEDIUM' || t.subtaskTotal > 0 || t.timeSpent > 0) && (
                  <div className="mt">
                    {t.priority !== 'MEDIUM' && <PriorityFlag priority={t.priority} />}
                    {t.subtaskTotal > 0 && <span><Icon name="tasks" size={13} />{t.subtaskDone}/{t.subtaskTotal}</span>}
                    {t.timeSpent > 0 && <span><Icon name="clock" size={13} />{formatDuration(t.timeSpent)}</span>}
                  </div>
                )}
                <div className="ft"><Due date={t.dueDate} status={t.status} /><People ids={t.assigneeIds} people={people} max={3} /></div>
              </article>
            ))}
            {onAdd && <QuickAdd placeholder={`Add to ${s.label}`} onAdd={title => onAdd(title, s.key)} />}
          </section>
        );
      })}
    </div>
  );
}

function QuickAdd({ placeholder, onAdd }: { placeholder: string; onAdd: (title: string) => Promise<void> }) {
  const [v, setV] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form className="w-add" onSubmit={async e => { e.preventDefault(); const t = v.trim(); if (!t || busy) return; setBusy(true); await onAdd(t); setV(''); setBusy(false); }}>
      <input value={v} onChange={e => setV(e.target.value)} placeholder={busy ? 'Adding…' : `+ ${placeholder}`} aria-label={placeholder} disabled={busy} />
    </form>
  );
}

/* ---------- List ---------- */
type SortKey = 'title' | 'status' | 'priority' | 'due' | 'time';
function List({ tasks, statuses, people, onOpen, onPatch, onAdd }: { tasks: TaskItem[]; statuses: StatusOption[]; people: Map<string, Person>; onOpen: (id: string) => void; onPatch: (id: string, c: Partial<TaskItem>, b: Record<string, unknown>) => Promise<boolean>; onAdd: (title: string) => Promise<void> }) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'due', dir: 1 });
  const order = new Map(statuses.map((s, i) => [s.key, i]));
  const rows = [...tasks].sort((a, b) => {
    const k = sort.key;
    const v = k === 'title' ? a.title.localeCompare(b.title)
      : k === 'status' ? (order.get(a.status) ?? 99) - (order.get(b.status) ?? 99)
      : k === 'priority' ? PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
      : k === 'time' ? a.timeSpent - b.timeSpent
      : (a.dueDate ? Date.parse(a.dueDate) : Infinity) - (b.dueDate ? Date.parse(b.dueDate) : Infinity);
    return (v || 0) * sort.dir;
  });
  const th = (key: SortKey, label: string, cls?: string) => (
    <th className={cls} aria-sort={sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => setSort(s => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : 1 }))}>{label}{sort.key === key && <span aria-hidden="true">{sort.dir === 1 ? '↑' : '↓'}</span>}</button>
    </th>
  );
  return <>
    <div className="w-card w-scroll">
      <table className="w-tbl" style={{ minWidth: 820 }}>
        <thead><tr><th style={{ width: 34 }} />{th('title', 'Task')}{th('status', 'Status')}<th>Assignees</th>{th('priority', 'Priority')}{th('due', 'Due')}{th('time', 'Logged', 'r')}</tr></thead>
        <tbody>
          {rows.map(t => {
            const done = isDoneStatus(t.status);
            return (
              <tr key={t.id} className="click" onClick={() => onOpen(t.id)}>
                <td onClick={e => e.stopPropagation()}>
                  <button type="button" className={`w-chk round${done ? ' on' : ''}`} aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
                    onClick={() => void onPatch(t.id, { status: done ? statuses[0]?.key || 'TODO' : 'DONE' }, done ? { status: statuses[0]?.key || 'TODO', endDate: null } : { status: 'DONE' })}>
                    {done && <Icon name="check" size={12} strokeWidth={3} />}
                  </button>
                </td>
                <td><span className="nm" style={done ? { color: 'var(--ink3)', textDecoration: 'line-through' } : undefined}>{t.title}</span>{t.subtaskTotal > 0 && <span className="w-due"> · {t.subtaskDone}/{t.subtaskTotal}</span>}</td>
                <td onClick={e => e.stopPropagation()}>
                  <select className="w-select" value={t.status} aria-label={`Status of ${t.title}`} onChange={e => void onPatch(t.id, { status: e.target.value }, { status: e.target.value })}>
                    {statuses.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </td>
                <td><People ids={t.assigneeIds} people={people} max={3} /></td>
                <td><PriorityFlag priority={t.priority} /></td>
                <td style={{ whiteSpace: 'nowrap' }}><Due date={t.dueDate} status={t.status} /></td>
                <td className="r num">{t.timeSpent ? formatDuration(t.timeSpent) : '—'}</td>
              </tr>
            );
          })}
          {rows.length === 0 && <tr><td colSpan={7} className="w-empty">No tasks match these filters.</td></tr>}
        </tbody>
      </table>
    </div>
    <div style={{ marginTop: 10, maxWidth: 420 }}><QuickAdd placeholder="New task" onAdd={onAdd} /></div>
  </>;
}

/* ---------- Timeline ---------- */
const DAY = 86_400_000;
function startOfWeek(d: Date) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

function Timeline({ tasks, statuses, onOpen }: { tasks: TaskItem[]; statuses: StatusOption[]; onOpen: (id: string) => void }) {
  const DAYS = 35;
  const [offset, setOffset] = useState(0);
  const [today] = useState(() => new Date());
  const from = new Date(startOfWeek(today).getTime() - 7 * DAY + offset * 14 * DAY);
  const to = new Date(from.getTime() + DAYS * DAY);
  const days = Array.from({ length: DAYS }, (_, i) => new Date(from.getTime() + i * DAY));
  const label = new Map(statuses.map(s => [s.key, s.label]));

  const spans = tasks.map(t => {
    const s = t.startDate || t.createdAt || t.dueDate;
    const e = t.dueDate || t.endDate || s;
    if (!s || !e) return null;
    let a = new Date(s).getTime(), b = new Date(e).getTime();
    if (b < a) [a, b] = [b, a];
    return { t, a, b: b + DAY / 2 };
  }).filter(Boolean) as { t: TaskItem; a: number; b: number }[];
  const visible = spans.filter(x => x.b >= from.getTime() && x.a < to.getTime()).sort((x, y) => x.a - y.a);
  const undated = tasks.length - spans.length;
  const pct = (ms: number) => Math.max(0, Math.min(100, ((ms - from.getTime()) / (DAYS * DAY)) * 100));
  const nowPct = pct(today.getTime());
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  return <>
    <div className="w-tools" style={{ marginTop: -4 }}>
      <div className="w-gnav">
        <button type="button" className="btn icon-btn" aria-label="Two weeks earlier" onClick={() => setOffset(o => o - 1)}><Icon name="left" size={16} /></button>
        <b>{fmt(from)} – {fmt(new Date(to.getTime() - DAY))}</b>
        <button type="button" className="btn icon-btn" aria-label="Two weeks later" onClick={() => setOffset(o => o + 1)}><Icon name="right" size={16} /></button>
        {offset !== 0 && <button type="button" className="btn btn-ghost" onClick={() => setOffset(0)}>Today</button>}
      </div>
      <div className="w-legend">{statuses.map(s => <span key={s.key}><i style={{ background: colorOf(s.key) }} />{s.label}</span>)}</div>
    </div>
    <div className="w-card w-scroll">
      <div className="w-gantt">
        <div className="w-gh">
          <div className="w-gn" style={{ color: 'var(--ink3)', fontWeight: 600 }}>Task</div>
          <div className="w-gdays" style={{ gridTemplateColumns: `repeat(${DAYS}, 1fr)` }}>
            {days.map(d => {
              const we = d.getDay() === 0 || d.getDay() === 6;
              const td = d.toDateString() === today.toDateString();
              const month = d.getTime() === from.getTime() || d.getDate() === 1 ? d.toLocaleDateString(undefined, { month: 'short' }) : '';
              return <span key={d.getTime()} className={`${we ? 'we' : ''}${td ? ' td' : ''}`} title={d.toDateString()}><small>{month || '\u00a0'}</small>{d.getDate()}</span>;
            })}
          </div>
        </div>
        {visible.map(({ t, a, b }) => {
          const left = pct(a), right = pct(b);
          return (
            <div key={t.id} className="w-gr">
              <div className="w-gn"><span className="w-dot" style={{ background: colorOf(t.status) }} /><span>{t.title}</span></div>
              <div className="w-gt">
                {nowPct > 0 && nowPct < 100 && <i className="w-gnow" style={{ left: `${nowPct}%` }} />}
                <button type="button" className="w-gbar" style={{ left: `${left}%`, width: `max(${right - left}%, 10px)`, background: colorOf(t.status), opacity: isDoneStatus(t.status) ? 0.6 : 1 }}
                  title={`${t.title} · ${label.get(t.status) || t.status} · ${shortDate(new Date(a).toISOString())} → ${shortDate(new Date(b).toISOString())}`} onClick={() => onOpen(t.id)}>
                  {right - left > 12 ? t.title : ''}
                </button>
                {right - left <= 12 && <span className="w-glab" style={right > 78 ? { right: `calc(${100 - left}% + 6px)` } : { left: `calc(${right}% + 6px)` }}>{t.title}</span>}
              </div>
            </div>
          );
        })}
        {visible.length === 0 && <div className="w-empty">No tasks fall in this window. Add start or due dates to see them here.</div>}
      </div>
    </div>
    {undated > 0 && <p className="text-muted" style={{ marginTop: 8, fontSize: 12.5 }}>{undated} task{undated === 1 ? ' has' : 's have'} no dates and {undated === 1 ? 'is' : 'are'} not shown.</p>}
  </>;
}

/* ---------- Workload ---------- */
function Workload({ tasks, statuses, people }: { tasks: TaskItem[]; statuses: StatusOption[]; people: Person[] }) {
  const [now] = useState(() => new Date());
  const rows = [...people.map(p => ({ id: p.id, person: p as Person | null })), { id: '', person: null }].map(({ id, person }) => {
    const mine = tasks.filter(t => (id ? t.assigneeIds.includes(id) : t.assigneeIds.length === 0));
    const counts = statuses.map(s => ({ key: s.key, n: mine.filter(t => t.status === s.key).length }));
    const openTasks = mine.filter(t => !isDoneStatus(t.status));
    return { id, person, total: mine.length, open: openTasks.length, overdue: openTasks.filter(t => isOverdue(t, now)).length, time: mine.reduce((n, t) => n + t.timeSpent, 0), counts };
  }).filter(r => r.total > 0).sort((a, b) => b.open - a.open || b.total - a.total);
  const max = Math.max(1, ...rows.map(r => r.total));

  if (!rows.length) return <div className="w-card w-empty"><b>No assigned work yet</b>Assign tasks to see how work is spread across the team.</div>;
  return <>
    <div className="w-tools"><div className="w-legend">{statuses.map(s => <span key={s.key}><i style={{ background: colorOf(s.key) }} />{s.label}</span>)}</div>
      <span className="sum">Shared tasks count once for each assignee.</span></div>
    <section className="w-card">
      {rows.map(r => (
        <div key={r.id || 'none'} className="w-wl">
          <div className="who">
            {r.person ? <Avatar name={r.person.name} seed={r.person.email} size="md" /> : <span className="w-chk round" style={{ width: 32, height: 32 }} aria-hidden="true" />}
            <span style={{ minWidth: 0 }}><b>{r.person?.name || 'Unassigned'}</b><small>{r.open} open{r.overdue > 0 ? ` · ${r.overdue} overdue` : ''}</small></span>
          </div>
          <div className="w-stack" style={{ width: `${(r.total / max) * 100}%`, minWidth: 24 }} role="img" aria-label={r.counts.filter(c => c.n).map(c => `${c.n} ${statuses.find(s => s.key === c.key)?.label}`).join(', ')}>
            {r.counts.filter(c => c.n).map(c => <i key={c.key} style={{ width: `${(c.n / r.total) * 100}%`, background: colorOf(c.key) }} />)}
          </div>
          <div className="nums"><b className="num" style={{ color: 'var(--ink)' }}>{r.total}</b> task{r.total === 1 ? '' : 's'} · {formatDuration(r.time)}</div>
        </div>
      ))}
    </section>
  </>;
}

