"use client";
/** "Ask" box on the Help page: plain questions in, cited answers out. The assistant can only
 *  answer and prepare a request draft; nothing is sent until the person presses Confirm. */
import { useState } from 'react';
import Link from 'next/link';
import { itsm, ItsmError } from './api';

type Citation = { citation: string; label?: string; slug: string | null; title: string };
type Missing = { key: string; label: string; type: string };
type Proposal = { proposal_id: string; action?: string; summary: string; missing_fields: Missing[];
  payload: { title?: string; description?: string; engineer_name?: string; starts_at?: string; duration?: number; topic?: string } };
type Answer = { status: string; answer: string; citations: Citation[]; proposals: Proposal[] };

/** Show [KB-INT-001 v0.1.0, Portal procedure] markers as small numbered links. */
function AnswerText({ a }: { a: Answer }) {
  const order: string[] = [];
  const parts = a.answer.split(/(\[[^\]]+\])/g).map((part, i) => {
    const inner = part.startsWith('[') ? part.slice(1, -1) : null;
    const c = inner ? a.citations.find(x => x.label === inner || x.citation === inner) : undefined;
    if (!c) return <span key={i}>{part}</span>;
    if (!order.includes(c.citation)) order.push(c.citation);
    const n = order.indexOf(c.citation) + 1;
    return c.slug ? <Link key={i} href={`/help/${c.slug}`} className="kb-cite" title={c.label}>{n}</Link>
      : <span key={i} className="kb-cite" title={c.label}>{n}</span>;
  });
  return <div className="kb-body" style={{ whiteSpace: 'pre-wrap' }}>{parts}</div>;
}

function ProposalCard({ p, onDone }: { p: Proposal; onDone: (msg: React.ReactNode) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = p.missing_fields.every(m => (values[m.key] || '').trim());
  const isBooking = p.action === 'create_booking';
  const confirm = async () => {
    setBusy(true); setError('');
    try {
      const r = await itsm<{ created: boolean; ticket?: { reference: string }; booking?: { starts_at: string; engineer_name: string } }>(
        `assistant/proposals/${p.proposal_id}/confirm`, { method: 'POST', json: isBooking ? {} : { form_data: values } });
      if (r.booking) { onDone(<>Booked with {r.booking.engineer_name}, {new Date(r.booking.starts_at).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}. See <Link href="/help/book">your meetings</Link>.</>); return; }
      if (!r.ticket) throw new Error('Unexpected reply');
      onDone(<>{r.created ? 'Request sent: ' : 'This is already being handled in '}<Link href={`/requests/${encodeURIComponent(r.ticket.reference)}`}>{r.ticket.reference}</Link>.</>);
    } catch (e) { setError((e as ItsmError).message); setBusy(false); }
  };
  const cancel = async () => { await itsm(`assistant/proposals/${p.proposal_id}/cancel`, { method: 'POST' }).catch(() => {}); onDone('Okay, nothing was sent.'); };
  return <div className="w-card p" style={{ marginTop: 10 }} role="group" aria-label={isBooking ? 'Meeting draft' : 'Request draft'}>
    <small style={{ color: 'var(--ink3)' }}>{isBooking ? 'Meeting, not booked yet' : 'Draft request, not sent yet'}</small>
    <div style={{ fontWeight: 650, margin: '2px 0 6px' }}>{p.summary}</div>
    {isBooking && p.payload.starts_at && <div style={{ color: 'var(--ink2)', marginBottom: 6 }}>
      {new Date(p.payload.starts_at).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })} · {p.payload.duration} min</div>}
    {p.missing_fields.map(m => <div key={m.key}>
      <label className="f" htmlFor={`m-${m.key}`}>{m.label} *</label>
      <input id={`m-${m.key}`} className="input" type={m.type === 'date' ? 'date' : 'text'} value={values[m.key] || ''}
        onChange={e => setValues(v => ({ ...v, [m.key]: e.target.value }))} />
    </div>)}
    {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
      <button className="btn btn-primary" disabled={busy || !ready} onClick={confirm}>{busy ? 'Sending…' : isBooking ? 'Confirm and book' : 'Confirm and send'}</button>
      <button className="btn" disabled={busy} onClick={cancel}>Not now</button>
    </div>
  </div>;
}

export default function Ask() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<Answer | null>(null);
  const [done, setDone] = useState<React.ReactNode>(null);
  const [error, setError] = useState('');
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 2 || busy) return;
    setBusy(true); setError(''); setDone(null);
    try { setA(await itsm<Answer>('assistant/ask', { method: 'POST', json: { question: q.trim() } })); }
    catch (err) { const ex = err as ItsmError; setError(ex.status === 403 ? 'The assistant is not switched on yet.' : ex.message); }
    finally { setBusy(false); }
  };
  return <section className="w-card p" aria-label="Ask the assistant">
    <form onSubmit={send} style={{ display: 'flex', gap: 8 }}>
      <input className="input kb-big" style={{ flex: 1 }} placeholder="Ask anything, e.g. how do I change who follows up HQ leads?"
        value={q} onChange={e => setQ(e.target.value)} aria-label="Your question" />
      <button className="btn btn-primary" disabled={busy || q.trim().length < 2}>{busy ? 'Thinking…' : 'Ask'}</button>
    </form>
    {error && <div className="w-err" role="alert" style={{ marginTop: 10 }}>{error}</div>}
    {a && <div style={{ marginTop: 14 }} aria-live="polite">
      <AnswerText a={a} />
      {a.citations.filter(c => c.slug).length > 0 && <div style={{ marginTop: 10, fontSize: 13, color: 'var(--ink3)' }}>
        Sources: {a.citations.filter(c => c.slug).map((c, i) => <span key={c.citation}>{i ? ' · ' : ''}<Link href={`/help/${c.slug}`}>{c.title}</Link></span>)}
      </div>}
      {!done && a.proposals.map(p => <ProposalCard key={p.proposal_id} p={p} onDone={setDone} />)}
      {done && <div className="w-hint" role="status">{done}</div>}
      <p style={{ marginTop: 10, fontSize: 12, color: 'var(--ink3)' }}>Answers come only from approved help articles. The assistant can&apos;t change anything for you.</p>
    </div>}
  </section>;
}
