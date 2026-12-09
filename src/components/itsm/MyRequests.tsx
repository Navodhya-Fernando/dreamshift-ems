"use client";
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import { itsm, fmtDate, StatusBadge, type Ticket } from './api';

const CLOSED = new Set(['closed', 'rejected', 'cancelled']);
const NEEDS_YOU = new Set(['waiting_for_info', 'awaiting_confirmation']);

export default function MyRequests({ initial }: { initial?: Ticket[] }) {
  const [items, setItems] = useState<Ticket[] | null>(initial ?? null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [q, setQ] = useState('');

  useEffect(() => {
    if (initial) return; // server already rendered the list
    itsm<{ items: Ticket[] }>('tickets?scope=mine&limit=200').then(d => setItems(d.items)).catch(e => setError(e.message));
  }, [initial]);

  const shown = (items || []).filter(t => (tab === 'open' ? !CLOSED.has(t.status) : CLOSED.has(t.status))
    && (!q || `${t.reference} ${t.title}`.toLowerCase().includes(q.toLowerCase())));
  const needsYou = (items || []).filter(t => NEEDS_YOU.has(t.status)).length;

  return <>
    <div className="w-hd">
      <div><h1>My requests</h1><p>Ask the technology team for help and follow your requests here.</p></div>
      <div className="act"><Link href="/requests/new" className="btn btn-primary"><Icon name="plus" size={16} />New request</Link></div>
    </div>
    {needsYou > 0 && <div className="w-hint" role="status"><b>{needsYou}</b> {needsYou === 1 ? 'request needs' : 'requests need'} your reply or confirmation.</div>}
    <div className="w-tools" style={{ marginTop: 12 }}>
      <div className="w-seg" role="tablist">
        {(['open', 'closed'] as const).map(k => <a key={k} href="#" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={e => { e.preventDefault(); setTab(k); }}>{k === 'open' ? 'Open' : 'Closed'}</a>)}
      </div>
      <input className="w-search" placeholder="Search requests" value={q} onChange={e => setQ(e.target.value)} aria-label="Search requests" />
      {items && <span className="sum">{shown.length} shown</span>}
    </div>
    <div className="w-card">
      {error && <div className="w-err" role="alert">{error}</div>}
      {!items && !error && <div className="w-empty">Loading your requests…</div>}
      {items && shown.length === 0 && <div className="w-empty"><b>{tab === 'open' ? 'No open requests' : 'Nothing closed yet'}</b>{tab === 'open' && <>Need something from the tech team? <Link href="/requests/new">Create a request</Link>.</>}</div>}
      {shown.map(t => (
        <Link key={t.id} href={`/requests/${encodeURIComponent(t.reference)}`} className="w-row">
          <div className="t"><b>{t.title}</b><small>{t.reference} · {t.request_type_name || t.category_name} · opened {fmtDate(t.created_at)}</small></div>
          {t.committed_deadline ? <span className="w-tag" title="Committed by engineering">Due {fmtDate(t.committed_deadline)}</span>
            : t.requested_deadline ? <span className="w-tag" title="Your requested date (not yet committed)">Asked for {fmtDate(t.requested_deadline)}</span> : null}
          <StatusBadge status={t.status} />
        </Link>
      ))}
    </div>
  </>;
}
