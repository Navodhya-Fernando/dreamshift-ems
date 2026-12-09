"use client";
/** Engineering: the registry of DreamShift systems, owners and what depends on what. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fmtDate, itsm, ItsmError } from './api';

type System = { id: string; code: string; name: string; component_type: string; description: string; criticality: string; environment: string;
  health_status: string; verified: boolean; verified_by: string | null; verified_at: string | null; technical_owner_id: string | null;
  business_owner_id: string | null; backup_owner_id: string | null; repository_url: string | null; documentation_urls: string[]; change_procedure: string };
type Edge = { from_code: string; to_code: string; kind: string; verified: boolean; description: string };
type Detail = System & { depends_on: Edge[]; used_by: Edge[]; knowledge_articles: string[] };
type Graph = { edges: (Edge & { hop: number; direction: string })[]; nodes: Record<string, { name: string; criticality: string }> };

const HEALTH: Record<string, string> = { healthy: 'done', degraded: 'review', down: 'blocked', unknown: 'custom' };
const KIND: Record<string, string> = { depends_on: 'needs', integrates_with: 'connects to', feeds_data_to: 'sends data to' };

export function SystemsList() {
  const [items, setItems] = useState<System[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { itsm<{ systems: System[] }>('systems').then(d => setItems(d.systems)).catch(e => setError(e.message)); }, []);
  const shown = (items || []).filter(s => !q || `${s.name} ${s.code} ${s.description}`.toLowerCase().includes(q.toLowerCase()));
  const unverified = (items || []).filter(s => !s.verified).length;
  return <>
    <div className="w-hd"><div><h1>Systems</h1><p>Every system the company relies on, who owns it, and what breaks if it goes down.</p></div>
      <div className="act"><Link className="btn" href="/itsm">Engineering</Link></div></div>
    {unverified > 0 && <div className="w-hint" role="status"><b>{unverified}</b> systems are suggestions that nobody has confirmed yet. Open one and confirm its owner and links.</div>}
    <div className="w-tools" style={{ marginTop: 12 }}><input className="w-search" placeholder="Search systems" aria-label="Search systems" value={q} onChange={e => setQ(e.target.value)} /></div>
    <div className="w-card">
      {error && <div className="w-err" role="alert">{error}</div>}
      {!items && !error && <div className="w-empty">Loading…</div>}
      {shown.map(s => <Link key={s.code} href={`/itsm/systems/${s.code}`} className="w-row">
        <span className="w-tag">{s.criticality}</span>
        <div className="t"><b>{s.name}</b><small>{s.description}</small></div>
        {!s.verified && <span className="w-tag" title="Not confirmed by an engineer yet">Unconfirmed</span>}
        <span className={`w-st ${HEALTH[s.health_status]}`}>{s.health_status}</span>
      </Link>)}
    </div>
  </>;
}

export function SystemDetail({ code }: { code: string }) {
  const [s, setS] = useState<Detail | null>(null);
  const [impact, setImpact] = useState<Graph | null>(null);
  const [error, setError] = useState<ItsmError | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => Promise.all([
    itsm<Detail>(`systems/${code}`).then(setS),
    itsm<Graph>(`systems/${code}/graph?direction=upstream&depth=4`).then(setImpact),
  ]).catch(setError);
  useEffect(() => { load(); }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const confirm = async () => {
    setBusy(true);
    try { await itsm(`systems/${code}`, { method: 'PUT', json: { verified: true } }); await load(); } catch (e) { setError(e as ItsmError); } finally { setBusy(false); }
  };

  if (error) return <div className="w-card p"><div className="w-err" role="alert">{error.status === 404 ? 'No such system.' : error.message}</div></div>;
  if (!s) return <div className="w-empty">Loading…</div>;
  const affected = impact ? Object.keys(impact.nodes).filter(c => c !== code) : [];
  return <div style={{ maxWidth: 860 }}>
    <div className="w-hd"><div><h1>{s.name}</h1><p>{s.description}</p></div>
      <div className="act"><Link className="btn" href="/itsm/systems">All systems</Link>{!s.verified && <button className="btn btn-primary" disabled={busy} onClick={confirm}>Confirm details are right</button>}</div></div>
    {!s.verified && <div className="w-hint">This entry was filled in automatically. Check the owner and dependencies, then confirm it.</div>}
    <div className="w-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginTop: 12 }}>
      <div className="w-card p"><small>Importance</small><div><b>{s.criticality}</b></div></div>
      <div className="w-card p"><small>Technical owner</small><div><b>{s.technical_owner_id || 'Not set'}</b></div></div>
      <div className="w-card p"><small>Confirmed</small><div><b>{s.verified ? `${s.verified_by}, ${fmtDate(s.verified_at)}` : 'Not yet'}</b></div></div>
    </div>
    <section className="w-card w-sec" aria-label="If this system goes down">
      <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>If {s.name} goes down, these may be affected</h2>
      {affected.length === 0 ? <div className="w-empty" style={{ padding: 16 }}>Nothing recorded depends on it.</div>
        : affected.map(c => <Link key={c} href={`/itsm/systems/${c}`} className="w-row"><div className="t"><b>{impact!.nodes[c].name}</b></div><span className="w-tag">{impact!.nodes[c].criticality}</span></Link>)}
    </section>
    <section className="w-card w-sec" aria-label="Connections">
      <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>Connections</h2>
      {[...s.depends_on.map(e => ({ e, other: e.to_code, text: `${s.name} ${KIND[e.kind] || e.kind}` })),
        ...s.used_by.map(e => ({ e, other: e.from_code, text: `${KIND[e.kind] || e.kind} ${s.name}:` }))].map(({ e, other, text }, i) =>
        <Link key={i} href={`/itsm/systems/${other}`} className="w-row"><div className="t">{e.from_code === s.code ? <>{text} <b>{other}</b></> : <><b>{other}</b> {text}</>}{e.description && <small>{e.description}</small>}</div>
          {!e.verified && <span className="w-tag">Unconfirmed</span>}</Link>)}
      {!s.depends_on.length && !s.used_by.length && <div className="w-empty" style={{ padding: 16 }}>No connections recorded.</div>}
    </section>
    {s.knowledge_articles.length > 0 && <section className="w-card w-sec" aria-label="Articles">
      <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>Help articles</h2>
      {s.knowledge_articles.map(a => <Link key={a} href={`/itsm/knowledge/${a}`} className="w-row"><div className="t"><b>{a}</b></div></Link>)}
    </section>}
  </div>;
}
