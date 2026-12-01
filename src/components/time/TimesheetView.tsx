"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon, { PauseGlyph, PlayGlyph, StopGlyph } from '@/components/ui/Icon';
import { colorFor } from '@/components/ui/Avatar';
import { TimerClock, useTimer } from '@/components/layout/TimerProvider';
import { formatDuration } from '@/lib/work/metrics';
import type { MyTask, TimeEntryItem, Timesheet } from '@/lib/work/types';
import { toastError, toastSuccess } from '@/lib/toast';
import IdleSettingsButton from './IdleSettingsButton';

const DAY = 86_400_000;
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const hours = (s: number) => (s ? (s / 3600).toFixed(s % 3600 === 0 ? 0 : 1) : '');
function mondayOf(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

export default function TimesheetView({ data, week }: { data: Timesheet; week?: string }) {
  const router = useRouter();
  const [now] = useState(() => new Date());
  const monday = useMemo(() => (week ? mondayOf(new Date(`${week}T12:00:00`)) : mondayOf(now)), [week, now]);
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setDate(d.getDate() + i); return d; });
  const weekEnd = new Date(monday); weekEnd.setDate(weekEnd.getDate() + 7);
  const entries = data.entries.filter(e => { const t = Date.parse(e.start); return t >= monday.getTime() && t < weekEnd.getTime(); });
  const total = entries.reduce((n, e) => n + e.seconds, 0);
  const isThisWeek = ymd(monday) === ymd(mondayOf(now));
  const [editing, setEditing] = useState<TimeEntryItem | 'new' | null>(null);

  useEffect(() => {
    const again = () => router.refresh();
    window.addEventListener('dreamshift:refresh-all', again);
    return () => window.removeEventListener('dreamshift:refresh-all', again);
  }, [router]);

  const go = (d: Date | null) => router.push(d ? `/time?week=${ymd(d)}` : '/time');
  const fmtRange = `${monday.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} – ${new Date(weekEnd.getTime() - DAY).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;

  // Grid: one row per task, one column per day.
  const rows = new Map<string, { title: string; project: string; ws: string; byDay: number[] }>();
  for (const e of entries) {
    const r = rows.get(e.taskId) || { title: e.taskTitle, project: e.projectName, ws: e.workspaceName, byDay: [0, 0, 0, 0, 0, 0, 0] };
    r.byDay[(new Date(e.start).getDay() + 6) % 7] += e.seconds;
    rows.set(e.taskId, r);
  }
  const dayTotals = days.map((_, i) => [...rows.values()].reduce((n, r) => n + r.byDay[i], 0));
  const byDate = new Map<string, TimeEntryItem[]>();
  for (const e of [...entries].sort((a, b) => b.start.localeCompare(a.start))) { const k = new Date(e.start).toDateString(); byDate.set(k, [...(byDate.get(k) || []), e]); }

  const exportCsv = () => {
    const lines = [['Date', 'Start', 'End', 'Hours', 'Task', 'Project', 'Workspace', 'Source', 'Note']];
    for (const e of [...entries].sort((a, b) => a.start.localeCompare(b.start))) lines.push([ymd(new Date(e.start)), hm(new Date(e.start)), hm(new Date(e.end)), (e.seconds / 3600).toFixed(2), e.taskTitle, e.projectName, e.workspaceName, e.source === 'MANUAL' ? 'Manual' : 'Timer', e.note]);
    const csv = lines.map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `timesheet-${ymd(monday)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  const remove = async (e: TimeEntryItem) => {
    if (!window.confirm(`Delete ${formatDuration(e.seconds)} on “${e.taskTitle}”? The task’s total goes down too.`)) return;
    const r = await fetch(`/api/time-entries/${e.id}`, { method: 'DELETE' });
    if (!r.ok) { toastError('Could not delete the entry'); return; }
    toastSuccess('Entry deleted'); router.refresh();
  };

  return <>
    <div className="w-hd">
      <div><h1>Timesheet</h1><p>{formatDuration(total)} {isThisWeek ? 'this week' : `in the week of ${fmtRange}`} · {entries.length} entr{entries.length === 1 ? 'y' : 'ies'}</p></div>
      <div className="act">
        <IdleSettingsButton />
        <button type="button" className="btn" onClick={exportCsv} disabled={!entries.length}><Icon name="download" size={16} />Export CSV</button>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}><Icon name="plus" size={16} />Add time</button>
      </div>
    </div>

    <TimerCard tasks={data.tasks} recentTaskIds={data.recentTaskIds} />

    <div className="w-tools w-sec">
      <div className="w-gnav">
        <button type="button" className="btn icon-btn" aria-label="Previous week" onClick={() => go(new Date(monday.getTime() - 7 * DAY))}><Icon name="left" size={16} /></button>
        <b>{fmtRange}</b>
        <button type="button" className="btn icon-btn" aria-label="Next week" disabled={isThisWeek} onClick={() => go(new Date(monday.getTime() + 7 * DAY))}><Icon name="right" size={16} /></button>
        {!isThisWeek && <button type="button" className="btn btn-ghost" onClick={() => go(null)}>This week</button>}
      </div>
      <span className="sum">Total <b className="num" style={{ color: 'var(--ink)' }}>{formatDuration(total)}</b></span>
    </div>

    <div className="w-card w-scroll">
      <table className="w-tbl w-ts" style={{ minWidth: 760 }}>
        <thead><tr><th>Task</th>{days.map((d, i) => <th key={i} className={`r${ymd(d) === ymd(now) ? ' today' : ''}`}>{d.toLocaleDateString(undefined, { weekday: 'short' })}<small>{d.getDate()}</small></th>)}<th className="r">Total</th></tr></thead>
        <tbody>
          {[...rows.entries()].map(([id, r]) => (
            <tr key={id}>
              <td><span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}><span className="w-dot" style={{ background: colorFor(r.ws || r.project) }} /><span style={{ minWidth: 0 }}><b className="nm" style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}>{r.title}</b><small className="w-due">{r.project}</small></span></span></td>
              {r.byDay.map((s, i) => <td key={i} className="r num">{hours(s) || <span className="w-due">–</span>}</td>)}
              <td className="r num"><b>{formatDuration(r.byDay.reduce((a, b) => a + b, 0))}</b></td>
            </tr>
          ))}
          {rows.size === 0 && <tr><td colSpan={9} className="w-empty">No time logged this week. Start the timer or use “Add time”.</td></tr>}
        </tbody>
        {rows.size > 0 && <tfoot><tr><td>Total (hours)</td>{dayTotals.map((s, i) => <td key={i} className="r num">{hours(s) || '–'}</td>)}<td className="r num"><b>{formatDuration(total)}</b></td></tr></tfoot>}
      </table>
    </div>

    <div style={{ display: 'grid', gap: 16 }} className="w-sec">
      {[...byDate.entries()].map(([day, list]) => (
        <section key={day} className="w-card">
          <div className="w-ch"><h2>{new Date(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</h2><div className="r"><b className="num">{formatDuration(list.reduce((n, e) => n + e.seconds, 0))}</b></div></div>
          {list.map(e => (
            <div key={e.id} className="w-row w-te">
              <span className="w-dot" style={{ background: colorFor(e.workspaceName || e.projectName) }} />
              <span className="t"><b>{e.taskTitle}</b><small>{e.projectName}{e.note ? ` · ${e.note}` : ''}</small></span>
              {e.source === 'MANUAL' && <span className="w-tag">Manual</span>}
              <span className="w-due tm">{clock(e.start)} – {clock(e.end)}</span>
              <b className="num dur">{formatDuration(e.seconds)}</b>
              <button type="button" className="btn btn-ghost icon-btn" aria-label={`Edit entry for ${e.taskTitle}`} onClick={() => setEditing(e)}><Icon name="edit" size={16} /></button>
              <button type="button" className="btn btn-ghost icon-btn" aria-label={`Delete entry for ${e.taskTitle}`} onClick={() => void remove(e)}><Icon name="trash" size={16} /></button>
            </div>
          ))}
        </section>
      ))}
    </div>

    <EntryDialog entry={editing} tasks={data.tasks} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />
  </>;
}

/* ---------- Timer card ---------- */
function TaskSelect({ tasks, value, onChange, id }: { tasks: MyTask[]; value: string; onChange: (v: string) => void; id?: string }) {
  const groups = [...new Set(tasks.map(t => t.projectName))].sort();
  return (
    <select id={id} className="input" value={value} onChange={e => onChange(e.target.value)} required>
      <option value="">Choose a task</option>
      {groups.map(g => <optgroup key={g} label={g}>{tasks.filter(t => t.projectName === g).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</optgroup>)}
    </select>
  );
}

function TimerCard({ tasks, recentTaskIds }: { tasks: MyTask[]; recentTaskIds: string[] }) {
  const { timer, act, busy } = useTimer();
  const [taskId, setTaskId] = useState('');
  const [note, setNote] = useState('');
  const [ago, setAgo] = useState(0);
  const recent = recentTaskIds.map(id => tasks.find(t => t.id === id)).filter(Boolean) as MyTask[];
  const running = timer && tasks.find(t => t.id === timer.taskId);

  if (timer) {
    return (
      <section className="w-card p w-timer on">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="w-due" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className={timer.runningSince ? 'w-livedot' : 'w-livedot off'} />{timer.runningSince ? 'Tracking' : 'Paused'} · started {clock(timer.startedAt)}</div>
          <b className="w-timer-task">{timer.taskTitle}</b>
          <small className="w-due">{running?.projectName || ''}{timer.note ? ` · ${timer.note}` : ''}</small>
        </div>
        <TimerClock className="w-timer-clock" />
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" disabled={busy} onClick={() => void act(timer.runningSince ? 'pause' : 'resume')}>{timer.runningSince ? <><PauseGlyph />Pause</> : <><PlayGlyph />Resume</>}</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act('stop')}><StopGlyph />Stop and save</button>
        </div>
      </section>
    );
  }
  return (
    <section className="w-card p">
      <form className="w-timer" onSubmit={async e => { e.preventDefault(); if (!taskId) return; if (await act('start', taskId, note.trim(), { startedMinutesAgo: ago })) { setNote(''); setAgo(0); } }}>
        <div className="w-timer-f" style={{ flex: 2 }}><label className="f" htmlFor="tm-task">Task</label><TaskSelect id="tm-task" tasks={tasks} value={taskId} onChange={setTaskId} /></div>
        <div className="w-timer-f" style={{ flex: 1.4 }}><label className="f" htmlFor="tm-note">What are you working on?</label><input id="tm-note" className="input" value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder="Optional note" /></div>
        <div className="w-timer-f" style={{ flex: 0.8 }}><label className="f" htmlFor="tm-ago">Started</label>
          <select id="tm-ago" className="input" value={ago} onChange={e => setAgo(Number(e.target.value))}>
            <option value={0}>Now</option>{[5, 10, 15, 30, 45, 60, 90, 120].map(m => <option key={m} value={m}>{m < 60 ? `${m} min ago` : `${m / 60} h ago`}</option>)}
          </select></div>
        <button className="btn btn-primary w-timer-go" disabled={!taskId || busy}><PlayGlyph />Start timer</button>
      </form>
      {recent.length > 0 && (
        <div className="w-recent"><span className="w-due">Recent</span>
          {recent.map(t => <button key={t.id} type="button" className="w-chip w-chipbtn" disabled={busy} onClick={() => void act('start', t.id, '')} title={`Start timing ${t.title}`}><PlayGlyph size={9} />{t.title}</button>)}
        </div>
      )}
    </section>
  );
}

/* ---------- Add / edit entry ---------- */
function EntryDialog({ entry, tasks, onClose, onSaved }: { entry: TimeEntryItem | 'new' | null; tasks: MyTask[]; onClose: () => void; onSaved: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const editing = entry && entry !== 'new' ? entry : null;
  const [taskId, setTaskId] = useState('');
  const [prevEntry, setPrevEntry] = useState(entry);
  if (entry !== prevEntry) { setPrevEntry(entry); setTaskId(editing?.taskId || ''); setError(''); }
  const options = editing && !tasks.some(t => t.id === editing.taskId)
    ? [{ id: editing.taskId, title: editing.taskTitle, projectName: editing.projectName } as MyTask, ...tasks] : tasks;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (entry && !d.open) d.showModal();
    if (!entry && d.open) d.close();
  }, [entry]);

  const start = editing ? new Date(editing.start) : null;
  const end = editing ? new Date(editing.end) : null;
  return (
    <dialog ref={ref} className="w-modal" aria-label={editing ? 'Edit time' : 'Add time'} onClose={onClose} onClick={e => { if (e.target === ref.current) onClose(); }}>
      {entry && <form key={editing?.id || 'new'} onSubmit={async e => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const date = String(f.get('date')); const s = String(f.get('start')); const en = String(f.get('end'));
        const startTime = new Date(`${date}T${s}:00`); let endTime = new Date(`${date}T${en}:00`);
        if (endTime <= startTime) endTime = new Date(endTime.getTime() + DAY); // crosses midnight
        if (!taskId) { setError('Choose a task.'); return; }
        if (endTime.getTime() - startTime.getTime() > 16 * 3_600_000) { setError('One entry can be at most 16 hours.'); return; }
        setBusy(true); setError('');
        try {
          const body = { taskId, startTime: startTime.toISOString(), endTime: endTime.toISOString(), note: String(f.get('note') || ''), source: 'MANUAL', requestId: editing ? undefined : crypto.randomUUID() };
          const r = await fetch(editing ? `/api/time-entries/${editing.id}` : '/api/time-entries', { method: editing ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.success) throw new Error(j.error || 'Could not save the entry');
          toastSuccess(editing ? 'Entry updated' : 'Time added'); onSaved();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the entry'); }
        finally { setBusy(false); }
      }}>
        <h2>{editing ? 'Edit time entry' : 'Add time manually'}</h2>
        <label className="f" htmlFor="te-task">Task</label>
        <TaskSelect id="te-task" tasks={options} value={taskId} onChange={setTaskId} />
        <div className="w-form3">
          <div><label className="f" htmlFor="te-date">Date</label><input id="te-date" name="date" type="date" className="input" required defaultValue={ymd(start || new Date())} max={ymd(new Date())} /></div>
          <div><label className="f" htmlFor="te-start">From</label><input id="te-start" name="start" type="time" className="input" required defaultValue={start ? hm(start) : '09:00'} /></div>
          <div><label className="f" htmlFor="te-end">To</label><input id="te-end" name="end" type="time" className="input" required defaultValue={end ? hm(end) : '10:00'} /></div>
        </div>
        <label className="f" htmlFor="te-note">Note</label>
        <input id="te-note" name="note" className="input" maxLength={1000} defaultValue={editing?.note || ''} placeholder="What did you do?" />
        <p className="text-muted" style={{ marginTop: 8, fontSize: 12.5 }}>The time is added to the task’s total. An end time earlier than the start counts as after midnight.</p>
        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add time'}</button></div>
      </form>}
    </dialog>
  );
}

