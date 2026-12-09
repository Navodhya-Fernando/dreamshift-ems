"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fmtDate, itsm, ItsmError, STATUS_LABEL, StatusBadge, type Category, type Ticket } from './api';

type Engineer = { person_id: string; name: string };

export default function TicketQueue() {
  const router = useRouter();
  const [items, setItems] = useState<Ticket[] | null>(null);
  const [error, setError] = useState<ItsmError | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [engineers, setEngineers] = useState<Engineer[]>([]);
  const [f, setF] = useState({ status: 'open', category: '', priority: '', assignee: '', q: '' });

  useEffect(() => {
    itsm<{ categories: Category[] }>('catalogue').then(d => setCats(d.categories)).catch(() => {});
    itsm<{ items: Engineer[] }>('admin/engineers').then(d => setEngineers(d.items)).catch(() => {});
  }, []);
  useEffect(() => {
    const p = new URLSearchParams({ scope: 'all', limit: '200' });
    Object.entries(f).forEach(([k, v]) => { if (v) p.set(k, v); });
    const id = setTimeout(() => { itsm<{ items: Ticket[] }>(`tickets?${p}`).then(d => { setItems(d.items); setError(null); }).catch(setError); }, f.q ? 250 : 0);
    return () => clearTimeout(id);
  }, [f]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(s => ({ ...s, [k]: e.target.value }));

  if (error?.status === 403) return <div className="w-card p"><div className="w-err">The engineering workspace is only available to the technology team.</div></div>;

  return <>
    <div className="w-hd"><div><h1>All tickets</h1><p>Filter, then open a ticket to triage, assign and commit.</p></div>
      <div className="act"><Link className="btn" href="/itsm">Overview</Link></div></div>
    <div className="w-tools">
      <input className="w-search" placeholder="Search title or reference" value={f.q} onChange={set('q')} aria-label="Search tickets" />
      <select className="w-select" value={f.status} onChange={set('status')} aria-label="Status"><option value="open">All open</option><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select className="w-select" value={f.category} onChange={set('category')} aria-label="Category"><option value="">All categories</option>{cats.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
      <select className="w-select" value={f.priority} onChange={set('priority')} aria-label="Priority"><option value="">Any priority</option>{['P1', 'P2', 'P3', 'P4'].map(p => <option key={p}>{p}</option>)}</select>
      <select className="w-select" value={f.assignee} onChange={set('assignee')} aria-label="Engineer"><option value="">Any engineer</option>{engineers.map(e => <option key={e.person_id} value={e.person_id}>{e.name}</option>)}</select>
      {items && <span className="sum">{items.length} tickets</span>}
    </div>
    <div className="w-card w-scroll">
      {error && <div className="w-err" role="alert">{error.message}</div>}
      <table className="w-tbl" style={{ minWidth: 860 }}>
        <thead><tr><th>Ref</th><th>Title</th><th>Requester</th><th>Category</th><th>Priority</th><th>Engineer</th><th>Requested</th><th>Committed</th><th>Status</th></tr></thead>
        <tbody>
          {!items && !error && <tr><td colSpan={9} className="w-empty">Loading…</td></tr>}
          {items?.length === 0 && <tr><td colSpan={9} className="w-empty">No tickets match these filters.</td></tr>}
          {items?.map(t => <tr key={t.id} className="click" onClick={() => router.push(`/itsm/tickets/${encodeURIComponent(t.reference)}`)}>
            <td className="num"><Link className="nm" href={`/itsm/tickets/${encodeURIComponent(t.reference)}`}>{t.reference}</Link></td>
            <td>{t.title}</td><td>{t.requester_name}</td><td>{t.category_name}</td><td>{t.priority}</td>
            <td>{t.assignee_name || <span style={{ color: 'var(--ink3)' }}>Unassigned</span>}</td>
            <td>{fmtDate(t.requested_deadline)}</td><td>{fmtDate(t.committed_deadline)}</td><td><StatusBadge status={t.status} /></td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </>;
}
