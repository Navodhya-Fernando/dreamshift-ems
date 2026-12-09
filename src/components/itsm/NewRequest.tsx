"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { itsm, ItsmError, type Category, type FormField, type RequestType, type Ticket } from './api';
import { DRAFT_KEY } from './chat';
import { ArticleSuggestions } from './kb';

type ChatDraft = {
  draft: { request_type: string; title: string; description: string; missing_information: string[]; method: string;
    suggested_engineer: { name: string | null; reason: string } | null; existing_ticket: { reference: string; title: string; status: string } | null };
  thread: { conversationId?: string; peerUserId?: string }; messageIds: string[];
};
function readChatDraft(): ChatDraft | null {
  try { const raw = sessionStorage.getItem(DRAFT_KEY); return raw ? JSON.parse(raw) as ChatDraft : null; } catch { return null; }
}

function Field({ f, value, onChange, error }: { f: FormField; value: unknown; onChange: (v: unknown) => void; error?: string }) {
  const id = `f-${f.key}`;
  const common = { id, 'aria-invalid': Boolean(error), 'aria-describedby': error ? `${id}-err` : undefined };
  let input: React.ReactNode;
  switch (f.type) {
    case 'textarea': input = <textarea {...common} className="input" rows={4} value={String(value ?? '')} onChange={e => onChange(e.target.value)} />; break;
    case 'number': input = <input {...common} className="input" type="number" min={f.min} max={f.max} value={value === undefined || value === '' ? '' : String(value)} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} />; break;
    case 'date': input = <input {...common} className="input" type="date" value={String(value ?? '')} onChange={e => onChange(e.target.value)} />; break;
    case 'datetime': input = <input {...common} className="input" type="datetime-local" value={String(value ?? '').slice(0, 16)} onChange={e => onChange(e.target.value ? withOffset(e.target.value) : '')} />; break;
    case 'select': input = <select {...common} className="input" value={String(value ?? '')} onChange={e => onChange(e.target.value)}><option value="">Choose…</option>{f.options?.map(o => <option key={o}>{o}</option>)}</select>; break;
    case 'multiselect': input = <div {...common} role="group" className="w-chips" style={{ flexWrap: 'wrap', overflow: 'visible' }}>{f.options?.map(o => { const on = Array.isArray(value) && value.includes(o); return <label key={o} className="w-chip"><input type="checkbox" checked={on} onChange={() => onChange(on ? (value as string[]).filter(x => x !== o) : [...((value as string[]) || []), o])} />{o}</label>; })}</div>; break;
    case 'boolean': input = <label><input {...common} type="checkbox" checked={Boolean(value)} onChange={e => onChange(e.target.checked)} /> Yes</label>; break;
    case 'url': input = <input {...common} className="input" type="url" placeholder="https://" value={String(value ?? '')} onChange={e => onChange(e.target.value)} />; break;
    case 'attachment': input = <p className="w-hint" style={{ marginTop: 0 }}>File uploads are coming soon. For now, paste a link in the description.</p>; break;
    default: input = <input {...common} className="input" value={String(value ?? '')} onChange={e => onChange(e.target.value)} />;
  }
  return <div>
    <label className="f" htmlFor={id}>{f.label}{f.required && <span aria-hidden="true"> *</span>}</label>
    {input}
    {f.help && <small style={{ color: 'var(--ink3)' }}>{f.help}</small>}
    {error && <div id={`${id}-err`} className="w-err" style={{ marginTop: 6 }}>{error}</div>}
  </div>;
}

function withOffset(local: string) {
  const d = new Date(local);
  const off = -d.getTimezoneOffset(), sign = off >= 0 ? '+' : '-', abs = Math.abs(off);
  return `${local}:00${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export default function NewRequest({ initialType, fromChat = false }: { initialType?: string; fromChat?: boolean }) {
  const router = useRouter();
  const [chat] = useState<ChatDraft | null>(() => (fromChat && typeof window !== 'undefined' ? readChatDraft() : null));
  const [cats, setCats] = useState<Category[] | null>(null);
  const [type, setType] = useState<RequestType | null>(null);
  const [title, setTitle] = useState(chat?.draft.title || '');
  const [description, setDescription] = useState(chat?.draft.description || '');
  const [impact, setImpact] = useState('');
  const [deadline, setDeadline] = useState('');
  const [form, setForm] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID()); // one idempotency key per form, so retries never duplicate

  useEffect(() => {
    itsm<{ categories: Category[] }>('catalogue').then(d => {
      setCats(d.categories);
      const pre = d.categories.flatMap(c => c.request_types).find(t => t.code === (chat?.draft.request_type || initialType));
      if (pre) setType(pre);
    }).catch(e => setError(e.message));
  }, [initialType, chat]);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!type || busy) return;
    setBusy(true); setError(''); setErrors({});
    const form_data = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== '' && v !== undefined && !(Array.isArray(v) && !v.length)));
    try {
      const ticket = { request_type: type.code, title, description, business_impact: impact, form_data, requested_deadline: deadline || undefined };
      let t: Ticket;
      if (chat) {
        // Created through EMS so it can check the messages again and post the ticket card into the chat.
        const r = await fetch('/api/itsm/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'create', ...chat.thread, messageIds: chat.messageIds, ticket }) });
        const d = await r.json();
        if (!r.ok) throw new ItsmError(d?.error?.message || d?.error || 'Could not create the request', r.status, d?.error?.details);
        t = d as Ticket;
        sessionStorage.removeItem(DRAFT_KEY);
      } else {
        t = await itsm<Ticket>('tickets', { method: 'POST', headers: { 'Idempotency-Key': key.current }, json: ticket });
      }
      router.push(`/requests/${encodeURIComponent(t.reference)}?created=1`);
    } catch (err) {
      const ex = err as ItsmError;
      setError(ex.message); if (ex.details) setErrors(ex.details);
      setBusy(false);
    }
  };

  if (!type) return <>
    <div className="w-hd"><div><h1>What do you need help with?</h1><p>Pick the closest option. You can explain the details next.</p></div>
      <div className="act"><Link href="/requests" className="btn">Back to my requests</Link></div></div>
    {error && <div className="w-err" role="alert">{error}</div>}
    {!cats && !error && <div className="w-empty">Loading…</div>}
    <div className="w-grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))' }}>
      {cats?.map(c => <section key={c.id} className="w-card p">
        <h2 style={{ fontSize: 15, fontWeight: 650 }}>{c.name}</h2>
        <p style={{ color: 'var(--ink3)', fontSize: 13, margin: '4px 0 10px' }}>{c.description}</p>
        {c.request_types.map(t => <button key={t.id} type="button" className="btn btn-ghost" style={{ display: 'flex', width: '100%', justifyContent: 'flex-start' }} onClick={() => setType(t)}>{t.name}</button>)}
      </section>)}
    </div>
  </>;

  return <form className="w-form" onSubmit={submit} noValidate style={{ maxWidth: 720 }}>
    <div className="w-hd"><div><h1>{type.name}</h1><p>Fields marked * are required. Everything else is optional.</p></div>
      <div className="act"><button type="button" className="btn" onClick={() => { setType(null); setForm({}); setErrors({}); }}>Change type</button></div></div>
    {chat && <div className="w-hint" role="note">
      <b>Drafted from {chat.messageIds.length} chat message{chat.messageIds.length === 1 ? '' : 's'}.</b> Check it before sending; nothing is created until you press Send.
      {chat.draft.suggested_engineer?.name && <> Likely engineer: {chat.draft.suggested_engineer.name}.</>}
      {chat.draft.missing_information.length > 0 && <> Still needed: {chat.draft.missing_information.join(', ')}.</>}
      {chat.draft.existing_ticket && <> These messages are already in <Link href={`/requests/${encodeURIComponent(chat.draft.existing_ticket.reference)}`}>{chat.draft.existing_ticket.reference}</Link>; sending again opens that request instead of creating a duplicate.</>}
    </div>}
    <div className="w-card p">
      <label className="f" htmlFor="title">Short summary *</label>
      <input id="title" className="input" required minLength={3} maxLength={200} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Lead export fails in the Intelligence Portal" />
      {!chat && <ArticleSuggestions text={title} />}
      {type.form_schema.map(f => <Field key={f.key} f={f} value={form[f.key]} error={errors[f.key]} onChange={v => setForm(s => ({ ...s, [f.key]: v }))} />)}
      <label className="f" htmlFor="desc">Anything else we should know?</label>
      <textarea id="desc" className="input" rows={4} value={description} onChange={e => setDescription(e.target.value)} />
      <details style={{ marginTop: 12 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Business impact and timing (optional)</summary>
        <label className="f" htmlFor="impact">How does this affect the business?</label>
        <textarea id="impact" className="input" rows={3} value={impact} onChange={e => setImpact(e.target.value)} />
        <label className="f" htmlFor="deadline">When would you like it by?</label>
        <input id="deadline" className="input" type="date" min={today} value={deadline} onChange={e => setDeadline(e.target.value)} style={{ maxWidth: 220 }} />
        <p className="w-hint">This is your preferred date. An engineer will confirm a delivery date once they review the work.</p>
      </details>
      {type.requires_approval && <p className="w-hint">This type of request needs approval before work starts.</p>}
      {error && <div className="w-err" role="alert">{error}</div>}
      <div className="ftr" style={{ marginTop: 16 }}><button className="btn btn-primary" disabled={busy || title.trim().length < 3}>{busy ? 'Sending…' : 'Send request'}</button></div>
    </div>
  </form>;
}
