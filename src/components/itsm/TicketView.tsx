"use client";
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import Avatar from '@/components/ui/Avatar';
import { toastError, toastSuccess } from '@/lib/toast';
import { ACTION_LABEL, fmtDate, fmtWhen, itsm, ItsmError, NEEDS_REASON, StatusBadge, type Comment, type Ticket } from './api';

type Engineer = { person_id: string; name: string; title: string };
type Mode = 'employee' | 'engineer';

// Employees see plain-language actions; engineers see the workflow names.
const EMPLOYEE_ACTION: Record<string, string> = { cancelled: 'Cancel request', closed: 'Yes, it is done', reopened: 'Reopen', triage: 'I have answered' };

export default function TicketView({ reference, mode, initialTicket, initialComments }: { reference: string; mode: Mode; initialTicket?: Ticket | null; initialComments?: Comment[] }) {
  const created = useSearchParams().get('created') === '1';
  const [t, setT] = useState<Ticket | null>(initialTicket ?? null);
  const [comments, setComments] = useState<Comment[]>(initialComments ?? []);
  const [engineers, setEngineers] = useState<Engineer[]>([]);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const engineer = mode === 'engineer';
  const enc = encodeURIComponent(reference);

  const load = useCallback(async () => {
    try {
      const [ticket, c] = await Promise.all([itsm<Ticket>(`tickets/${enc}`), itsm<{ items: Comment[] }>(`tickets/${enc}/comments`)]);
      setT(ticket); setComments(c.items); setError('');
    } catch (e) { setError((e as Error).message); }
  }, [enc]);
  const hasInitial = Boolean(initialTicket);
  useEffect(() => { if (!hasInitial) void load(); }, [load, hasInitial]);
  useEffect(() => { if (engineer) itsm<{ items: Engineer[] }>('admin/engineers').then(d => setEngineers(d.items)).catch(() => {}); }, [engineer]);

  const fail = (e: unknown) => {
    const ex = e as ItsmError;
    toastError(ex.status === 409 && /changed by someone else/.test(ex.message) ? 'Someone else just updated this. Reloaded the latest version.' : ex.message);
    if (ex.status === 409) void load();
  };

  const move = async (to: string) => {
    if (!t) return;
    const needsText = NEEDS_REASON.has(to) || (to === 'awaiting_confirmation' && !t.resolution) || (to === 'closed' && engineer && !t.resolution);
    if (needsText && pending !== to) { setPending(to); setReason(''); return; }
    setBusy(true);
    try {
      const resolution = ['awaiting_confirmation', 'closed'].includes(to) && pending === to ? reason : undefined;
      const updated = await itsm<Ticket>(`tickets/${enc}/transitions`, { method: 'POST', json: {
        expected_version: t.version, to, reason: NEEDS_REASON.has(to) ? reason : undefined, resolution } });
      setPending(null); setT({ ...updated, allowed_transitions: undefined }); await load();
      toastSuccess('Updated');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const patch = async (changes: Record<string, unknown>) => {
    if (!t) return;
    try { await itsm<Ticket>(`tickets/${enc}`, { method: 'PATCH', json: { expected_version: t.version, changes } }); await load(); toastSuccess('Saved'); }
    catch (e) { fail(e); }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reply.trim()) return;
    setBusy(true);
    try {
      await itsm(`tickets/${enc}/comments`, { method: 'POST', json: { body: reply, visibility: engineer && internal ? 'internal' : 'public' } });
      setReply(''); setInternal(false); await load();
    } catch (err) { fail(err); } finally { setBusy(false); }
  };

  if (error) return <div className="w-card p"><div className="w-err" role="alert">{error}</div><p style={{ marginTop: 12 }}><Link href={engineer ? '/itsm/tickets' : '/requests'}>Back</Link></p></div>;
  if (!t) return <div className="w-empty">Loading…</div>;

  const actions = (t.allowed_transitions || []).filter(a => engineer || a in EMPLOYEE_ACTION);
  const label = (a: string) => (engineer ? ACTION_LABEL[a] : EMPLOYEE_ACTION[a]) || a;

  return <>
    <nav className="w-crumbs" aria-label="Breadcrumb" style={{ marginBottom: 8 }}>
      <Link href={engineer ? '/itsm/tickets' : '/requests'}>{engineer ? 'All tickets' : 'My requests'}</Link> / <span>{t.reference}</span>
    </nav>
    <div className="w-hd">
      <div><h1>{t.title}</h1><p>{t.reference} · {t.request_type_name || t.kind} · opened {fmtWhen(t.created_at)}{engineer && t.requester_name ? ` by ${t.requester_name}` : ''}</p></div>
      <div className="act"><StatusBadge status={t.status} /></div>
    </div>
    {created && <div className="w-ok" role="status">Request sent. You will get an inbox notification when an engineer replies.</div>}
    {!engineer && t.status === 'waiting_for_info' && <div className="w-hint">The engineer needs more information. Reply below, then press “I have answered”.</div>}
    {!engineer && t.status === 'awaiting_confirmation' && <div className="w-hint">The engineer thinks this is done. Check it, then confirm or reopen.</div>}

    <div className="w-split w-split-wide" style={{ marginTop: 16 }}>
      <div>
        <section className="w-card p">
          {t.description && <p style={{ whiteSpace: 'pre-wrap' }}>{t.description}</p>}
          {Object.keys(t.form_data || {}).length > 0 && <dl className="w-props" style={{ marginTop: 12 }}>
            {Object.entries(t.form_data).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k.replace(/_/g, ' ')}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{Array.isArray(v) ? v.join(', ') : String(v)}</dd></div>)}
          </dl>}
          {t.business_impact && <><h3 className="f">Business impact</h3><p style={{ whiteSpace: 'pre-wrap' }}>{t.business_impact}</p></>}
          {t.resolution && <div className="w-ok"><b>Resolution:</b> {t.resolution}</div>}
        </section>

        <section className="w-card p w-sec" aria-label="Conversation">
          <h2 style={{ fontSize: 15, fontWeight: 650, marginBottom: 8 }}>Conversation</h2>
          {comments.length === 0 && <p style={{ color: 'var(--ink3)' }}>No replies yet.</p>}
          <ol style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {comments.map(c => <li key={c.id} className="w-row" style={{ alignItems: 'flex-start', padding: '10px 0', background: c.visibility === 'internal' ? 'var(--orange-soft, var(--well))' : undefined }}>
              <Avatar name={c.author_name || 'System'} seed={c.author_id || 'system'} />
              <div className="t"><small>{c.author_name || 'System'} · {fmtWhen(c.created_at)}{c.visibility === 'internal' && <b> · Internal note</b>}</small><p style={{ whiteSpace: 'pre-wrap', marginTop: 4 }}>{c.body}</p></div>
            </li>)}
          </ol>
          {!['rejected', 'cancelled'].includes(t.status) && <form onSubmit={send} style={{ marginTop: 12 }}>
            <label className="f" htmlFor="reply">{engineer && internal ? 'Internal note (engineers only)' : 'Reply'}</label>
            <textarea id="reply" className="input" rows={3} value={reply} onChange={e => setReply(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(e); }} />
            <div className="ftr" style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
              {engineer && <label style={{ marginRight: 'auto' }}><input type="checkbox" checked={internal} onChange={e => setInternal(e.target.checked)} /> Internal note</label>}
              <button className="btn btn-primary" disabled={busy || !reply.trim()}>{engineer && internal ? 'Add note' : 'Send reply'}</button>
            </div>
          </form>}
        </section>
      </div>

      <aside>
        {actions.length > 0 && <section className="w-card p">
          <h2 style={{ fontSize: 15, fontWeight: 650, marginBottom: 8 }}>Actions</h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {actions.map(a => <button key={a} type="button" className={`btn ${['rejected', 'cancelled'].includes(a) ? 'btn-danger' : ''}`} disabled={busy} onClick={() => move(a)}>{label(a)}</button>)}
          </div>
          {pending && <div style={{ marginTop: 12 }}>
            <label className="f" htmlFor="reason">{NEEDS_REASON.has(pending) ? 'Reason' : 'Resolution details'}</label>
            <textarea id="reason" className="input" rows={3} value={reason} onChange={e => setReason(e.target.value)} autoFocus />
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" className="btn btn-primary" disabled={busy || !reason.trim()} onClick={() => move(pending)}>{label(pending)}</button>
              <button type="button" className="btn" onClick={() => setPending(null)}>Back</button>
            </div>
          </div>}
        </section>}

        <section className="w-card p w-sec">
          <dl className="w-props">
            <dt>Status</dt><dd><StatusBadge status={t.status} /></dd>
            <dt>Engineer</dt><dd>{engineer
              ? <select className="w-select" aria-label="Assigned engineer" value={t.assignee_id || ''} onChange={e => patch({ assignee_id: e.target.value || null })}>
                  <option value="">Unassigned{t.suggested_assignee_id ? ` (suggested: ${engineers.find(x => x.person_id === t.suggested_assignee_id)?.name || 'see routing'})` : ''}</option>
                  {engineers.map(x => <option key={x.person_id} value={x.person_id}>{x.name}</option>)}
                </select>
              : t.assignee_name || (t.assignee_id ? 'Assigned' : 'Not yet assigned')}</dd>
            <dt>Requested by</dt><dd>{fmtDate(t.requested_deadline)}</dd>
            <dt>Committed</dt><dd>{engineer
              ? <input className="w-select" type="date" aria-label="Committed delivery date" defaultValue={t.committed_deadline?.slice(0, 10) || ''} key={t.version}
                  onBlur={e => { const v = e.target.value; if (v !== (t.committed_deadline?.slice(0, 10) || '')) void patch({ committed_deadline: v ? `${v}T17:00:00${offset()}` : null }); }} />
              : t.committed_deadline ? fmtDate(t.committed_deadline) : 'Not yet committed'}</dd>
            {engineer && <>
              <dt>Priority</dt><dd><select className="w-select" aria-label="Priority" value={t.priority} onChange={e => patch({ priority: e.target.value })}>{['P1', 'P2', 'P3', 'P4'].map(p => <option key={p}>{p}</option>)}</select></dd>
              <dt>Estimate</dt><dd><input className="w-select" type="number" min={0} step={15} aria-label="Estimated effort in minutes" defaultValue={t.estimated_effort_minutes ?? ''} key={`e${t.version}`} style={{ width: 90 }}
                onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== t.estimated_effort_minutes) void patch({ estimated_effort_minutes: v }); }} /> min</dd>
              <dt>Approval</dt><dd>{t.approval_status.replace(/_/g, ' ')}</dd>
            </>}
            {t.related_systems.length > 0 && <><dt>Systems</dt><dd>{t.related_systems.map(s => <span key={s} className="w-tag">{s}</span>)}</dd></>}
          </dl>
          {!engineer && <p className="w-hint">Requested dates are your preference. The committed date is what engineering has agreed to.</p>}
        </section>
      </aside>
    </div>
  </>;
}

function offset() {
  const off = -new Date().getTimezoneOffset(), abs = Math.abs(off);
  return `${off >= 0 ? '+' : '-'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}
