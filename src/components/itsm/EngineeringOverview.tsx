"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Bar, Kpi } from '@/components/work/ui';
import { fmtDate, itsm, ItsmError, StatusBadge, type Ticket } from './api';

type Workload = { id: string; name: string; title: string; open_tickets: number; open_estimate_minutes: number; overdue: number; planned_capacity_minutes: number };
type Overview = Record<'awaiting_triage' | 'high_priority_incidents' | 'overdue_commitments' | 'upcoming_deadlines' | 'awaiting_requester' | 'pending_approvals' | 'recently_completed', Ticket[]>
  & { engineer_workload: Workload[]; counts_by_status: Record<string, number> };

const SECTIONS: [keyof Overview, string, string][] = [
  ['awaiting_triage', 'New requests awaiting triage', 'Nothing waiting for triage.'],
  ['high_priority_incidents', 'High-priority incidents', 'No open P1 or P2 incidents.'],
  ['overdue_commitments', 'Overdue commitments', 'Nothing overdue.'],
  ['upcoming_deadlines', 'Due in the next 7 days', 'No commitments due this week.'],
  ['awaiting_requester', 'Waiting on the requester', 'No one owes us a reply.'],
  ['pending_approvals', 'Pending approvals', 'No approvals pending.'],
  ['recently_completed', 'Recently completed', 'Nothing closed yet.'],
];

function List({ items, empty }: { items: Ticket[]; empty: string }) {
  if (!items.length) return <div className="w-empty" style={{ padding: 16 }}>{empty}</div>;
  return <>{items.map(t => <Link key={t.id} href={`/itsm/tickets/${encodeURIComponent(t.reference)}`} className="w-row">
    <span className="w-tag">{t.priority}</span>
    <div className="t"><b>{t.title}</b><small>{t.reference} · {t.requester_name}{t.assignee_name ? ` → ${t.assignee_name}` : ''}{t.committed_deadline ? ` · due ${fmtDate(t.committed_deadline)}` : ''}</small></div>
    <StatusBadge status={t.status} />
  </Link>)}</>;
}

export default function EngineeringOverview({ initial }: { initial?: Record<string, unknown> | null }) {
  const [d, setD] = useState<Overview | null>((initial as Overview | null | undefined) ?? null);
  const [error, setError] = useState<ItsmError | null>(null);
  useEffect(() => { if (!initial) itsm<Overview>('dashboard/overview').then(setD).catch(setError); }, [initial]);

  if (error) return <div className="w-card p"><div className="w-err" role="alert">{error.status === 403 ? 'The engineering workspace is only available to the technology team.' : error.message}</div></div>;
  const open = d ? Object.entries(d.counts_by_status).filter(([s]) => !['closed', 'rejected', 'cancelled'].includes(s)).reduce((n, [, c]) => n + c, 0) : 0;

  return <>
    <div className="w-hd">
      <div><h1>Engineering</h1><p>Requests, incidents and team capacity for Technology &amp; Solutions Engineering.</p></div>
      <div className="act"><Link className="btn" href="/itsm/knowledge">Help articles</Link><Link className="btn" href="/itsm/systems">Systems</Link><Link className="btn" href="/itsm/schedule">Schedule</Link><Link className="btn" href="/itsm/access">Access</Link><Link className="btn" href="/itsm/tickets">All tickets</Link><Link className="btn btn-primary" href="/requests/new">New ticket</Link></div>
    </div>
    {!d ? <div className="w-empty">Loading…</div> : <>
      <div className="w-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <Kpi label="Open tickets" value={open} />
        <Kpi label="Awaiting triage" value={d.awaiting_triage.length} />
        <Kpi label="Overdue" value={d.overdue_commitments.length} tone={d.overdue_commitments.length ? 'late' : undefined} />
        <Kpi label="Waiting on requester" value={d.awaiting_requester.length} />
      </div>
      <section className="w-card w-sec" aria-label="Engineer workload">
        <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>Engineer workload</h2>
        {d.engineer_workload.map(w => {
          const pct = w.planned_capacity_minutes ? Math.round((w.open_estimate_minutes / w.planned_capacity_minutes) * 100) : 0;
          return <div key={w.id} className="w-row">
            <div className="t"><b>{w.name}</b><small>{w.title} · {w.open_tickets} open · {Math.round(w.open_estimate_minutes / 60)}h estimated of {Math.round(w.planned_capacity_minutes / 60)}h weekly plan{w.overdue ? ` · ${w.overdue} overdue` : ''}</small></div>
            <div style={{ width: 160 }}><Bar value={Math.min(pct, 100)} color={pct > 100 ? 'var(--red)' : undefined} /></div>
            <span className="w-tag" title="Estimated open work as a share of planned weekly capacity">{pct}%</span>
          </div>;
        })}
      </section>
      <div className="w-split w-sec">
        {SECTIONS.map(([key, title, empty]) => <section key={key} className="w-card" aria-label={title}>
          <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>{title}</h2>
          <List items={d[key] as Ticket[]} empty={empty} />
        </section>)}
      </div>
    </>}
  </>;
}
