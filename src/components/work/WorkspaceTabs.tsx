"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Icon from '@/components/ui/Icon';
import Avatar, { colorFor } from '@/components/ui/Avatar';
import { formatDuration, shortDate } from '@/lib/work/metrics';
import type { WorkspaceDetail } from '@/lib/work/types';
import { Bar, Due, HealthPill, People, StatusPill } from './ui';
import { toastSuccess } from '@/lib/toast';

const ROLE_LABEL: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Company admin', WORKSPACE_ADMIN: 'Workspace admin', EMPLOYEE: 'Member' };
type Report = { activeProjects: number; tasksCompletedThisWeek: number; tasksStartedThisWeek: number; overdueOpenTasks: number; productivityScore: number; weekEnding: string };

export default function WorkspaceTabs({ data }: { data: WorkspaceDetail }) {
  const [tab, setTab] = useState<'projects' | 'members' | 'report'>('projects');
  const people = new Map(data.people.map(p => [p.id, p]));
  const color = colorFor(data.workspace.name);
  const projectName = new Map(data.projects.map(p => [p.id, p.name]));

  return <>
    <div className="w-tabs" role="tablist" aria-label="Workspace sections">
      {([['projects', 'Projects', 'folder'], ['members', 'Members', 'users'], ['report', 'Weekly report', 'analytics']] as const).map(([k, label, icon]) => (
        <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}><Icon name={icon} size={16} />{label}</button>
      ))}
    </div>

    {tab === 'projects' && <>
      {data.projects.length === 0 ? <div className="w-card w-empty"><b>No projects yet</b>Use “New project” to add the first one.</div> : (
        <div className="w-card w-scroll">
          <table className="w-tbl" style={{ minWidth: 780 }}>
            <thead><tr><th>Project</th><th>Status</th><th>Owner</th><th style={{ width: 190 }}>Progress</th><th className="r">Open</th><th className="r">Logged</th><th className="r">Deadline</th></tr></thead>
            <tbody>
              {data.projects.map(p => (
                <tr key={p.id}>
                  <td><Link className="nm" href={`/projects/${p.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><span className="w-dot" style={{ background: color }} />{p.name}</Link></td>
                  <td><HealthPill health={p.health} /></td>
                  <td>{p.ownerId && people.get(p.ownerId) ? <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', whiteSpace: 'nowrap' }}><Avatar name={people.get(p.ownerId)!.name} seed={people.get(p.ownerId)!.email} />{people.get(p.ownerId)!.name.split(' ')[0]}</span> : <span className="w-due">—</span>}</td>
                  <td><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1 }}><Bar value={p.stats.progress} color={color} /></div><span className="num" style={{ width: 36, textAlign: 'right', fontSize: 12.5 }}>{p.stats.progress}%</span></div></td>
                  <td className="r num">{p.stats.open}{p.stats.overdue > 0 && <span style={{ color: 'var(--red)' }}> · {p.stats.overdue} late</span>}</td>
                  <td className="r num">{formatDuration(p.stats.timeSpent)}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>{shortDate(p.deadline)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="w-split w-sec">
        <section className="w-card">
          <div className="w-ch"><h2>Upcoming deadlines</h2></div>
          {data.upcoming.length ? data.upcoming.map(t => (
            <Link key={t.id} href={`/projects/${t.projectId}?task=${t.id}`} className="w-row">
              <People ids={t.assigneeIds.slice(0, 1)} people={people} />
              <span className="t"><b>{t.title}</b><small>{projectName.get(t.projectId)}</small></span>
              <StatusPill status={t.status} />
              <span style={{ width: 92, textAlign: 'right' }}><Due date={t.dueDate} status={t.status} /></span>
            </Link>
          )) : <div className="w-empty">No open tasks with deadlines.</div>}
        </section>
        <section className="w-card">
          <div className="w-ch"><h2>Recently updated</h2></div>
          {data.recent.length ? data.recent.map(t => (
            <Link key={t.id} href={`/projects/${t.projectId}?task=${t.id}`} className="w-row">
              <People ids={t.assigneeIds.slice(0, 1)} people={people} />
              <span className="t"><b>{t.title}</b><small>{projectName.get(t.projectId)} · updated {shortDate(t.updatedAt)}</small></span>
              <StatusPill status={t.status} />
            </Link>
          )) : <div className="w-empty">Nothing has changed yet.</div>}
        </section>
      </div>
    </>}

    {tab === 'members' && <Members data={data} />}
    {tab === 'report' && <WeeklyReport workspaceId={data.workspace.id} />}
  </>;
}

function Members({ data }: { data: WorkspaceDetail }) {
  const people = new Map(data.people.map(p => [p.id, p]));
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return <>
    <section className="w-card">
      <div className="w-ch"><h2>{data.members.length} member{data.members.length === 1 ? '' : 's'}</h2>
        {data.canManage && <div className="r"><button type="button" className="btn" onClick={() => { setError(''); dialog.current?.showModal(); }}><Icon name="plus" size={16} />Invite</button></div>}
      </div>
      {data.members.map(m => {
        const p = people.get(m.userId);
        return (
          <div key={m.userId} className="w-row">
            <Avatar name={p?.name} seed={p?.email || m.userId} size="md" />
            <span className="t"><b>{p?.name || 'Former member'}</b><small>{p?.title || p?.email || ''}</small></span>
            <span className="w-tag">{ROLE_LABEL[m.role] || m.role}</span>
            <span className="num" style={{ width: 110, textAlign: 'right', fontSize: 12.5 }}>{m.openTasks} open{m.overdueTasks > 0 && <span style={{ color: 'var(--red)' }}> · {m.overdueTasks} late</span>}</span>
          </div>
        );
      })}
    </section>
    <dialog ref={dialog} className="w-modal" aria-label="Invite to workspace" onClick={e => { if (e.target === dialog.current) dialog.current?.close(); }}>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('');
        const f = new FormData(e.currentTarget);
        try {
          const r = await fetch(`/api/workspaces/${data.workspace.id}/members`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.get('email'), role: f.get('role') }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok || !j.success) throw new Error(j.error || 'Could not add this person.');
          dialog.current?.close(); toastSuccess('Member added'); router.refresh();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not add this person.'); }
        finally { setBusy(false); }
      }}>
        <h2>Invite to {data.workspace.name}</h2>
        <label className="f" htmlFor="inv-email">Email</label>
        <input id="inv-email" name="email" type="email" className="input" required placeholder="name@dreamshift.net" />
        <label className="f" htmlFor="inv-role">Role</label>
        <select id="inv-role" name="role" className="input" defaultValue="EMPLOYEE"><option value="EMPLOYEE">Member</option><option value="WORKSPACE_ADMIN">Workspace admin</option></select>
        <p className="text-muted" style={{ marginTop: 8 }}>They need an EMS account already; ask a company admin to create one if not.</p>
        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr"><button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add member'}</button></div>
      </form>
    </dialog>
  </>;
}

function WeeklyReport({ workspaceId }: { workspaceId: string }) {
  const [state, setState] = useState<{ loading: boolean; report?: Report; error?: string }>({ loading: true });
  useEffect(() => {
    let live = true;
    fetch(`/api/workspaces/${workspaceId}/reports/weekly`).then(r => r.json().then(j => ({ ok: r.ok, j })))
      .then(({ ok, j }) => { if (live) setState(ok && j.success ? { loading: false, report: j.data } : { loading: false, error: j.error || 'Could not load the report.' }); })
      .catch(() => { if (live) setState({ loading: false, error: 'Could not load the report.' }); });
    return () => { live = false; };
  }, [workspaceId]);
  if (state.loading) return <div className="w-card w-empty"><span className="ds-shiny">Building this week’s report…</span></div>;
  if (state.error || !state.report) return <div className="w-card w-empty"><b>Report unavailable</b>{state.error === 'Workspace admin access required' ? 'Weekly reports are visible to this workspace’s admins.' : state.error}</div>;
  const r = state.report;
  return (
    <section className="w-card p">
      <h2 style={{ fontSize: 15, fontWeight: 650 }}>Week ending {shortDate(r.weekEnding)}</h2>
      <p className="text-muted" style={{ margin: '4px 0 10px' }}>Last 7 days across every project in this workspace.</p>
      {([['Active projects', r.activeProjects], ['Tasks completed', r.tasksCompletedThisWeek], ['Tasks started', r.tasksStartedThisWeek], ['Open and overdue', r.overdueOpenTasks], ['Completion rate', `${r.productivityScore}%`]] as const).map(([k, v]) => (
        <div key={k} className="w-row" style={{ padding: '10px 0' }}><span className="t text-muted">{k}</span><b className="num">{v}</b></div>
      ))}
    </section>
  );
}
