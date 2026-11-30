"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import Avatar from '@/components/ui/Avatar';
import type { MyProject, Person } from '@/lib/work/types';
import { toastError, toastSuccess } from '@/lib/toast';
import { PRIORITY_LABEL } from '@/components/work/ui';

type Rule = { _id: string; title: string; projectId: string; assigneeId: string; cadence: string; priority?: string; nextRunAt: string; lastRunAt?: string; active: boolean; lastError?: string };
const CADENCE: Record<string, string> = { DAILY: 'Every day', WEEKDAYS: 'Every weekday (Mon–Fri)', WEEKLY: 'Every week', MONTHLY: 'Every month' };
const today = () => new Date().toISOString().slice(0, 10);
const nice = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '—');

export default function RecurringManager({ projects, people, meId }: { projects: MyProject[]; people: Person[]; meId?: string }) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [requestId, setRequestId] = useState('');
  const [cadence, setCadence] = useState('WEEKLY');
  const [start, setStart] = useState(today);
  const [version, setVersion] = useState(0);
  const projectName = new Map(projects.map(p => [p.id, p.name]));
  const person = new Map(people.map(p => [p.id, p]));
  const groups = [...new Set(projects.filter(p => !p.closed).map(p => p.workspaceName))].sort();

  useEffect(() => {
    let live = true;
    fetch('/api/tasks/recurring').then(r => r.json()).then(j => { if (live) { if (j.success) setRules(j.data); else setError(j.error || 'Could not load schedules'); } }).catch(() => { if (live) setError('Could not load schedules'); });
    return () => { live = false; };
  }, [version]);

  const startDay = new Date(`${start}T12:00:00`);
  const explain = cadence === 'MONTHLY' ? `on day ${startDay.getDate()} of each month (the last day in shorter months)` : cadence === 'WEEKLY' ? `every ${startDay.toLocaleDateString(undefined, { weekday: 'long' })}` : cadence === 'WEEKDAYS' ? 'Monday to Friday' : 'every day';

  return <>
    <Link href="/tasks" className="w-crumb"><Icon name="left" size={16} />My tasks</Link>
    <div className="w-hd"><div><h1>Recurring tasks</h1><p>Routine work that creates itself: weekly reports, monthly invoices, daily check-ins.</p></div></div>
    <div className="w-split" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.3fr)' }}>
      <form className="w-card p w-form" onSubmit={async e => {
        e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
        setBusy(true); const id = requestId || crypto.randomUUID(); setRequestId(id);
        try {
          const r = await fetch('/api/tasks/recurring', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: f.get('title'), description: f.get('description'), projectId: f.get('project'), assigneeId: f.get('assignee') || meId, cadence, priority: f.get('priority'), startDate: start, requestId: id }) });
          const j = await r.json();
          if (!r.ok || !j.success) throw new Error(j.error || 'Could not save the schedule');
          toastSuccess(j.data.warning || 'Schedule created'); form.reset(); setRequestId(''); setStart(today()); setVersion(v => v + 1);
        } catch (err) { toastError(err instanceof Error ? err.message : 'Could not save the schedule'); }
        finally { setBusy(false); }
      }}>
        <h2>New schedule</h2>
        <label className="f" htmlFor="rc-title">Task name</label>
        <input id="rc-title" name="title" className="input" required maxLength={200} placeholder="e.g. Send weekly client report" onChange={() => setRequestId('')} />
        <label className="f" htmlFor="rc-desc">Description <span className="text-muted">(optional)</span></label>
        <textarea id="rc-desc" name="description" className="input" rows={2} />
        <div className="w-form2">
          <div><label className="f" htmlFor="rc-project">Project</label>
            <select id="rc-project" name="project" className="input" required defaultValue=""><option value="">Choose…</option>{groups.map(g => <optgroup key={g} label={g}>{projects.filter(p => !p.closed && p.workspaceName === g).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}</select></div>
          <div><label className="f" htmlFor="rc-who">Assignee</label>
            <select id="rc-who" name="assignee" className="input" defaultValue={meId || ''}>{people.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === meId ? ' (me)' : ''}</option>)}</select></div>
          <div><label className="f" htmlFor="rc-cad">Repeats</label>
            <select id="rc-cad" className="input" value={cadence} onChange={e => setCadence(e.target.value)}>{Object.entries(CADENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div><label className="f" htmlFor="rc-pri">Priority</label>
            <select id="rc-pri" name="priority" className="input" defaultValue="MEDIUM">{(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></div>
        </div>
        <label className="f" htmlFor="rc-start">First due date</label>
        <input id="rc-start" type="date" className="input" required min={today()} value={start} onChange={e => setStart(e.target.value)} />
        <p className="w-hint">Creates a task due <b>{explain}</b>, starting {nice(startDay.toISOString())}. Each task appears on its due day, and you get an assignment notification.</p>
        <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create schedule'}</button></div>
      </form>

      <section className="w-card">
        <div className="w-ch"><h2>Your schedules</h2>{rules && <span className="w-due">{rules.filter(r => r.active).length} active</span>}</div>
        {error && <div className="w-err" role="alert" style={{ margin: 16 }}>{error}</div>}
        {!rules && !error ? <div className="w-empty"><span className="ds-shiny">Loading…</span></div> : rules?.length === 0 ? <div className="w-empty"><b>No schedules yet</b>Create one on the left.</div> : rules?.map(r => {
          const who = person.get(String(r.assigneeId));
          return (
            <div key={r._id} className="w-row" style={{ alignItems: 'flex-start' }}>
              <span className="w-ib" data-type={r.active ? 'assignment' : 'system'}><Icon name="refresh" size={15} /></span>
              <span className="t">
                <b style={r.active ? undefined : { color: 'var(--ink3)' }}>{r.title}</b>
                <small>{projectName.get(String(r.projectId)) || 'Project'} · {CADENCE[r.cadence] || r.cadence}</small>
                <small>{r.active ? <>Next: <b style={{ color: 'var(--ink)' }}>{nice(r.nextRunAt)}</b></> : 'Paused'}{r.lastRunAt ? ` · last created ${nice(r.lastRunAt)}` : ''}</small>
                {r.lastError && <small style={{ color: 'var(--red)' }}>{r.lastError}</small>}
              </span>
              {who && <Avatar name={who.name} seed={who.email} />}
              <button type="button" className="btn" disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch('/api/tasks/recurring', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r._id, active: !r.active }) });
                  const j = await res.json(); if (!res.ok || !j.success) throw new Error(j.error || 'Update failed');
                  setVersion(v => v + 1);
                } catch (err) { toastError(err instanceof Error ? err.message : 'Update failed'); } finally { setBusy(false); }
              }}>{r.active ? 'Pause' : 'Resume'}</button>
            </div>
          );
        })}
      </section>
    </div>
  </>;
}
