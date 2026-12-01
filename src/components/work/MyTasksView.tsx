"use client";
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Icon from '@/components/ui/Icon';
import { colorFor } from '@/components/ui/Avatar';
import { daysUntil, formatDuration, isDoneStatus, isOverdue, normalizePriority, shortDate } from '@/lib/work/metrics';
import type { MyTask, MyWork, StatusOption, TaskItem } from '@/lib/work/types';
import { toastError } from '@/lib/toast';
import { Due, PriorityFlag } from './ui';
import TaskPanel from './TaskPanel';
import NewTaskDialog from './NewTaskDialog';
import { Board } from './ProjectView';
import { updateTask } from './taskApi';

type View = 'list' | 'board' | 'done';
const DEFAULT_STATUSES: StatusOption[] = [{ key: 'TODO', label: 'To Do' }, { key: 'IN_PROGRESS', label: 'In Progress' }, { key: 'IN_REVIEW', label: 'In Review' }, { key: 'BLOCKED', label: 'Blocked' }, { key: 'DONE', label: 'Done' }];
const BUCKETS = [
  { key: 'late', label: 'Overdue' }, { key: 'today', label: 'Today' }, { key: 'week', label: 'Next 7 days' },
  { key: 'later', label: 'Later' }, { key: 'none', label: 'No due date' },
] as const;

function bucketOf(t: TaskItem, now: Date): typeof BUCKETS[number]['key'] {
  if (!t.dueDate) return 'none';
  if (isOverdue(t, now)) return 'late';
  const d = daysUntil(t.dueDate, now) ?? 99;
  return d <= 0 ? 'today' : d <= 7 ? 'week' : 'later';
}

export default function MyTasksView({ work }: { work: MyWork }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [prev, setPrev] = useState(work);
  const [open, setOpen] = useState<MyTask[]>(work.open);
  const [done, setDone] = useState<MyTask[]>(work.done);
  if (work !== prev) { setPrev(work); setOpen(work.open); setDone(work.done); }

  const [q, setQ] = useState('');
  const [proj, setProj] = useState('all');
  const [pri, setPri] = useState('all');
  const [creating, setCreating] = useState(search.get('new') === '1');
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderEnd, setOlderEnd] = useState(false);
  const [now] = useState(() => new Date());

  const view = (['list', 'board', 'done'].includes(search.get('view') || '') ? search.get('view') : 'list') as View;
  const openId = search.get('task');
  const projectsById = useMemo(() => new Map(work.projects.map(p => [p.id, p])), [work.projects]);
  const people = useMemo(() => new Map(work.people.map(p => [p.id, p])), [work.people]);

  const setParam = useCallback((key: string, value: string | null) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value); else next.delete(key);
    next.delete('new');
    const qs = next.toString();
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  }, [pathname]);

  // The top-bar "New task" button fires this when you are already on My tasks.
  useEffect(() => {
    const onNew = () => setCreating(true);
    window.addEventListener('dreamshift:new-task', onNew);
    return () => window.removeEventListener('dreamshift:new-task', onNew);
  }, []);

  const all = useMemo(() => [...open, ...done], [open, done]);
  const patch = useCallback(async (id: string, changes: Partial<TaskItem>, body: Record<string, unknown>) => {
    const before = all.find(t => t.id === id);
    if (!before) return false;
    const after = { ...before, ...changes, updatedAt: new Date().toISOString() };
    const place = (t: MyTask) => {
      setOpen(list => { const rest = list.filter(x => x.id !== id); return isDoneStatus(t.status) ? rest : [...rest, t]; });
      setDone(list => { const rest = list.filter(x => x.id !== id); return isDoneStatus(t.status) ? [t, ...rest] : rest; });
    };
    place(after);
    try { await updateTask(id, body); return true; }
    catch (e) { place(before); toastError(e instanceof Error ? e.message : 'Could not save that change'); return false; }
  }, [all]);

  const matches = (t: MyTask) => (!q || t.title.toLowerCase().includes(q.toLowerCase()) || t.projectName.toLowerCase().includes(q.toLowerCase()))
    && (proj === 'all' || t.projectId === proj) && (pri === 'all' || t.priority === pri);
  const shownOpen = open.filter(matches);
  const shownDone = done.filter(matches);
  const usedProjects = [...new Map(all.map(t => [t.projectId, t.projectName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const active = openId ? all.find(t => t.id === openId) : undefined;
  const statusesFor = (t: TaskItem) => projectsById.get(t.projectId)?.statuses || DEFAULT_STATUSES;
  const lateCount = open.filter(t => isOverdue(t, now)).length;

  const loadOlder = async () => {
    setOlderBusy(true);
    try {
      const oldest = done.reduce((m, t) => (t.updatedAt && t.updatedAt < m ? t.updatedAt : m), new Date().toISOString());
      const r = await fetch(`/api/tasks?scope=assigned&status=DONE&fields=lite&limit=50&before=${encodeURIComponent(oldest)}`);
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || 'Could not load older tasks');
      type Raw = { _id: string; title: string; status: string; priority: string; projectId?: { _id: string; name: string }; workspaceId?: { name: string }; assigneeIds?: { _id: string }[]; dueDate?: string; endDate?: string; updatedAt?: string; createdAt?: string; timeSpent?: number; subtaskTotalCount?: number; subtaskCompletedCount?: number };
      const rows: MyTask[] = (j.data as Raw[]).map(d => ({
        id: d._id, title: d.title, status: 'DONE', priority: normalizePriority(d.priority), projectId: d.projectId?._id || '', projectName: d.projectId?.name || 'No project', workspaceName: d.workspaceId?.name || '',
        assigneeIds: (d.assigneeIds || []).map(a => a._id), dueDate: d.dueDate, endDate: d.endDate, updatedAt: d.updatedAt, createdAt: d.createdAt,
        timeSpent: d.timeSpent || 0, subtaskTotal: d.subtaskTotalCount || 0, subtaskDone: d.subtaskCompletedCount || 0,
      }));
      setDone(list => [...list, ...rows.filter(r => !list.some(x => x.id === r.id))]);
      if (rows.length < 50) setOlderEnd(true);
    } catch (e) { toastError(e instanceof Error ? e.message : 'Could not load older tasks'); }
    finally { setOlderBusy(false); }
  };

  return <>
    <div className="w-hd">
      <div>
        <h1>My tasks</h1>
        <p>{open.length} open{lateCount ? ` · ${lateCount} overdue` : ''} · {formatDuration(work.loggedThisWeek)} logged this week</p>
      </div>
      <div className="act">
        <Link href="/tasks/recurring" className="btn"><Icon name="refresh" size={16} />Recurring</Link>
        <Link href="/tasks/bulk" className="btn"><Icon name="download" size={16} />Import CSV</Link>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} />New task</button>
      </div>
    </div>

    <div className="w-tabs" role="tablist" aria-label="Task views">
      {([['list', 'By due date', 'list'], ['board', 'Board', 'board'], ['done', `Done (${done.length}${olderEnd ? '' : '+'})`, 'check']] as const).map(([k, label, icon]) => (
        <button key={k} role="tab" aria-selected={view === k} onClick={() => setParam('view', k === 'list' ? null : k)}><Icon name={icon} size={16} />{label}</button>
      ))}
    </div>

    <div className="w-tools">
      <input className="w-search" type="search" placeholder="Filter by task or project" value={q} onChange={e => setQ(e.target.value)} aria-label="Filter tasks" />
      <select className="w-select" value={proj} onChange={e => setProj(e.target.value)} aria-label="Project">
        <option value="all">All projects</option>
        {usedProjects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <select className="w-select" value={pri} onChange={e => setPri(e.target.value)} aria-label="Priority">
        <option value="all">Any priority</option><option value="URGENT">Urgent</option><option value="HIGH">High</option><option value="MEDIUM">Normal</option><option value="LOW">Low</option>
      </select>
      {(q || proj !== 'all' || pri !== 'all') && <button type="button" className="btn btn-ghost" onClick={() => { setQ(''); setProj('all'); setPri('all'); }}>Clear</button>}
    </div>

    {view === 'list' && (open.length === 0 ? (
      <div className="w-card w-empty"><b>No open tasks</b>New work assigned to you shows up here. <button type="button" className="btn btn-ghost" onClick={() => setCreating(true)}>Create a task</button></div>
    ) : (
      <div style={{ display: 'grid', gap: 16 }}>
        {BUCKETS.map(b => {
          const rows = shownOpen.filter(t => bucketOf(t, now) === b.key).sort((x, y) => (x.dueDate || '').localeCompare(y.dueDate || '') || x.title.localeCompare(y.title));
          if (!rows.length) return null;
          return (
            <section key={b.key} className="w-card">
              <div className="w-ch"><h2 style={b.key === 'late' ? { color: 'var(--red)' } : undefined}>{b.label}</h2><span className="w-due">{rows.length}</span></div>
              {rows.map(t => <Row key={t.id} t={t} statuses={statusesFor(t)} onOpen={() => setParam('task', t.id)} onPatch={patch} />)}
            </section>
          );
        })}
        {shownOpen.length === 0 && <div className="w-card w-empty">No tasks match these filters.</div>}
      </div>
    ))}

    {view === 'board' && (
      <Board tasks={shownOpen} statuses={DEFAULT_STATUSES.filter(s => s.key !== 'DONE')} people={people} subtitle={t => (t as MyTask).projectName}
        onOpen={id => setParam('task', id)} onMove={(id, status) => void patch(id, { status }, { status })} />
    )}

    {view === 'done' && (
      <section className="w-card">
        {shownDone.length ? shownDone.map(t => <Row key={t.id} t={t} statuses={statusesFor(t)} onOpen={() => setParam('task', t.id)} onPatch={patch} />) : <div className="w-empty">Nothing completed in the last 14 days.</div>}
        {!olderEnd && <div style={{ padding: 12, textAlign: 'center' }}><button type="button" className="btn" disabled={olderBusy} onClick={() => void loadOlder()}>{olderBusy ? 'Loading…' : 'Load older'}</button></div>}
      </section>
    )}

    {active && (
      <TaskPanel key={active.id} task={active} projectName={(active as MyTask).projectName} statuses={statusesFor(active)} people={work.people}
        onPatch={(changes, body) => patch(active.id, changes, body)} onClose={() => setParam('task', null)}
        onRemoved={() => { setOpen(l => l.filter(t => t.id !== active.id)); setDone(l => l.filter(t => t.id !== active.id)); setParam('task', null); router.refresh(); }}
        onDuplicated={() => router.refresh()} />
    )}

    <NewTaskDialog open={creating} onClose={() => { setCreating(false); setParam('new', null); }} projects={work.projects} people={work.people} meId={work.me?.id}
      onCreated={t => {
        const p = projectsById.get(t.projectId);
        if (work.me && t.assigneeIds.includes(work.me.id)) setOpen(l => [{ ...t, projectName: p?.name || '', workspaceName: p?.workspaceName || '' }, ...l]);
        router.refresh();
      }} />
  </>;
}

function Row({ t, statuses, onOpen, onPatch }: { t: MyTask; statuses: StatusOption[]; onOpen: () => void; onPatch: (id: string, c: Partial<TaskItem>, b: Record<string, unknown>) => Promise<boolean> }) {
  const done = isDoneStatus(t.status);
  const first = statuses[0]?.key || 'TODO';
  return (
    <div className="w-row w-trow" role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen(); }}>
      <button type="button" className={`w-chk round${done ? ' on' : ''}`} aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
        onClick={e => { e.stopPropagation(); void onPatch(t.id, { status: done ? first : 'DONE' }, done ? { status: first, endDate: null } : { status: 'DONE' }); }}>
        {done && <Icon name="check" size={12} strokeWidth={3} />}
      </button>
      <span className="t">
        <b style={done ? { color: 'var(--ink3)', textDecoration: 'line-through' } : undefined}>{t.title}</b>
        <small><span className="w-dot" style={{ background: colorFor(t.workspaceName || t.projectName), width: 8, height: 8, marginRight: 6 }} />{t.projectName}{t.subtaskTotal > 0 ? ` · ${t.subtaskDone}/${t.subtaskTotal} subtasks` : ''}{t.timeSpent > 0 ? ` · ${formatDuration(t.timeSpent)}` : ''}</small>
      </span>
      <span className="w-trow-meta" onClick={e => e.stopPropagation()}>
        {!done && <select className="w-select" value={t.status} aria-label={`Status of ${t.title}`} onChange={e => void onPatch(t.id, { status: e.target.value }, { status: e.target.value })}>
          {statuses.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>}
        <span className="w-trow-pri">{t.priority !== 'MEDIUM' && <PriorityFlag priority={t.priority} />}</span>
      </span>
      <span className="w-trow-due">{done ? <span className="w-due">Done {shortDate(t.endDate || t.updatedAt)}</span> : <Due date={t.dueDate} status={t.status} />}</span>
    </div>
  );
}
