"use client";
/** Book time with an engineer (everyone) and manage working hours, leave, meetings and
 *  recurring work (engineers). Three simple steps, plain words, times in the viewer's own zone. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { itsm, ItsmError } from './api';

type Engineer = { id: string; name: string; title: string; expertise: string[] };
type Slot = { starts_at: string; ends_at: string };
type Booking = { id: string; engineer_id: string; engineer_name: string | null; requester_id: string; requester_name: string | null;
  starts_at: string; ends_at: string; topic: string; status: string; ticket_reference: string | null };
type Hours = { person_id: string; time_zone: string; hours: { weekday: number; starts: string; ends: string }[] };
type Leave = { id: string; starts_at: string; ends_at: string; reason: string };
type Recurring = { id: string; title: string; request_type: string; frequency: string; weekday: number | null; day_of_month: number | null;
  next_due: string; active: boolean; last_error: string | null; last_ticket_reference: string | null; assignee_id: string | null };

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const dayLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const whenLabel = (b: { starts_at: string; ends_at: string }) => `${dayLabel(b.starts_at)}, ${timeLabel(b.starts_at)} – ${timeLabel(b.ends_at)}`;

function MeetingList({ items, scope, onChange }: { items: Booking[] | null; scope: 'mine' | 'engineer'; onChange: () => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const cancel = async (b: Booking) => {
    setBusy(b.id); setError('');
    try { await itsm(`schedule/bookings/${b.id}/cancel`, { method: 'POST', json: { reason: '' } }); onChange(); }
    catch (e) { setError((e as ItsmError).message); } finally { setBusy(''); }
  };
  if (!items) return <div className="w-empty">Loading…</div>;
  if (!items.length) return <div className="w-empty" style={{ padding: 16 }}>No meetings coming up.</div>;
  return <>
    {error && <div className="w-err" role="alert">{error}</div>}
    {items.map(b => <div key={b.id} className="w-row">
      <div className="t"><b>{scope === 'mine' ? `With ${b.engineer_name}` : `With ${b.requester_name}`}</b>
        <small>{whenLabel(b)} · {b.topic}{b.ticket_reference ? ` · ${b.ticket_reference}` : ''}</small></div>
      <button className="btn" disabled={busy === b.id} onClick={() => cancel(b)}>{busy === b.id ? 'Cancelling…' : 'Cancel'}</button>
    </div>)}
  </>;
}

/** Everyone: pick a person, pick a time, say what it is about. */
export function BookTime() {
  const [engineers, setEngineers] = useState<Engineer[] | null>(null);
  const [who, setWho] = useState<Engineer | null>(null);
  const [duration, setDuration] = useState(30);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [day, setDay] = useState('');
  // One key per attempt: a double click is safe, and re-booking a slot after cancelling is a new booking.
  const [attempt, setAttempt] = useState('');
  const [topic, setTopic] = useState('');
  const [ticket, setTicket] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Booking | null>(null);
  const [mine, setMine] = useState<Booking[] | null>(null);

  const loadMine = useCallback(() => { itsm<{ items: Booking[] }>('schedule/bookings').then(d => setMine(d.items)).catch(() => setMine([])); }, []);
  useEffect(() => {
    itsm<{ items: Engineer[] }>('schedule/engineers').then(d => setEngineers(d.items)).catch(e => setError(e.message));
    loadMine();
  }, [loadMine]);
  useEffect(() => {
    if (!who) return;
    let live = true;
    itsm<{ slots: Slot[] }>(`schedule/engineers/${encodeURIComponent(who.id)}/slots?duration=${duration}&days=14&limit=400`)
      .then(d => { if (live) setSlots(d.slots); }).catch(e => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [who, duration]);

  const byDay = useMemo(() => {
    const out: [string, Slot[]][] = [];
    for (const s of slots || []) {
      const key = new Date(s.starts_at).toDateString();
      const last = out[out.length - 1];
      if (last && last[0] === key) last[1].push(s); else out.push([key, [s]]);
    }
    return out;
  }, [slots]);

  const pick = (e: Engineer | null) => { setWho(e); setSlots(null); setSlot(null); setDay(''); setError(''); };
  const book = async () => {
    if (!who || !slot) return;
    setBusy(true); setError('');
    try {
      const b = await itsm<Booking>('schedule/bookings', { method: 'POST', headers: { 'Idempotency-Key': attempt },
        json: { engineer_id: who.id, starts_at: slot.starts_at, duration, topic: topic.trim(), ticket_reference: ticket.trim() || undefined } });
      setDone(b); loadMine();
    } catch (e) {
      const ex = e as ItsmError;
      setError(ex.message);
      if (ex.status === 409) { setSlot(null); setSlots(null); setWho({ ...who }); } // refresh times
    } finally { setBusy(false); }
  };
  const restart = () => { setDone(null); pick(null); setTopic(''); setTicket(''); };

  return <div style={{ maxWidth: 760 }}>
    <div className="w-hd"><div><h1>Talk to an engineer</h1><p>Book a short call with the tech team. Pick a person, pick a time, and say what it is about.</p></div>
      <div className="act"><Link className="btn" href="/help">Help</Link></div></div>

    {done ? <div className="w-card p" role="status">
      <div style={{ fontSize: 17, fontWeight: 650 }}>You&apos;re booked</div>
      <p style={{ marginTop: 6 }}>{who?.name}, {whenLabel(done)}. You&apos;ll both get a notification in EMS.</p>
      <div style={{ marginTop: 12 }}><button className="btn btn-primary" onClick={restart}>Book another</button></div>
    </div> : <>
      <section className="w-card p" aria-label="Step 1: who">
        <small style={{ color: 'var(--ink3)', display: 'block' }}>Step 1</small>
        <div style={{ fontWeight: 650, marginBottom: 8 }}>Who would you like to talk to?</div>
        {error && !who && <div className="w-err" role="alert">{error}</div>}
        {!engineers && !error && <div className="w-empty">Loading…</div>}
        {engineers && !engineers.length && <div className="w-empty">Nobody has opened their calendar yet. Please <Link href="/requests/new">ask the tech team</Link> instead.</div>}
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {engineers?.map(e => <button key={e.id} className={`w-card p${who?.id === e.id ? ' on' : ''}`} aria-pressed={who?.id === e.id}
            style={{ textAlign: 'left', cursor: 'pointer', outline: who?.id === e.id ? '2px solid var(--acc)' : undefined }} onClick={() => pick(e)}>
            <b>{e.name}</b><div style={{ fontSize: 13, color: 'var(--ink2)' }}>{e.title}</div>
            {e.expertise.length > 0 && <div style={{ fontSize: 12, color: 'var(--ink3)', marginTop: 4 }}>Good for: {e.expertise.join(', ')}</div>}
          </button>)}
        </div>
      </section>

      {who && <section className="w-card p w-sec" aria-label="Step 2: when">
        <small style={{ color: 'var(--ink3)', display: 'block' }}>Step 2</small>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 650 }}>When suits you?</div>
          <div className="w-seg" role="tablist" aria-label="Length">
            {[15, 30, 60].map(m => <a key={m} href="#" role="tab" aria-selected={duration === m} className={duration === m ? 'on' : ''}
              onClick={e => { e.preventDefault(); setDuration(m); setSlots(null); setSlot(null); }}>{m} min</a>)}
          </div>
        </div>
        {!slots && <div className="w-empty">Finding free times…</div>}
        {slots && !slots.length && <div className="w-empty">{who.name} has no free time in the next two weeks. Try someone else.</div>}
        {byDay.length > 0 && <>
          <div role="tablist" aria-label="Day" style={{ display: 'flex', gap: 6, overflowX: 'auto', margin: '12px 0 4px', paddingBottom: 2 }}>
            {byDay.slice(0, 10).map(([key, list]) => {
              const d = new Date(list[0].starts_at), on = (day || byDay[0][0]) === key;
              return <button key={key} role="tab" aria-selected={on} className={`btn${on ? ' btn-primary' : ''}`}
                style={{ flex: 'none', flexDirection: 'column', height: 'auto', padding: '6px 12px', lineHeight: 1.2 }}
                onClick={() => { setDay(key); setSlot(null); }}>
                <span style={{ fontSize: 12, opacity: .8 }}>{d.toLocaleDateString(undefined, { weekday: 'short' })}</span>
                <span style={{ fontWeight: 650 }}>{d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
              </button>;
            })}
          </div>
          {(() => {
            const list = (byDay.find(([k]) => k === (day || byDay[0][0])) || byDay[0])[1];
            const parts: [string, Slot[]][] = [['Morning', list.filter(x => new Date(x.starts_at).getHours() < 12)],
              ['Afternoon', list.filter(x => new Date(x.starts_at).getHours() >= 12)]];
            return parts.filter(([, l]) => l.length).map(([label, l]) => <div key={label} style={{ marginTop: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink2)', marginBottom: 6 }}>{label}</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {l.map(x => <button key={x.starts_at} className={`btn${slot?.starts_at === x.starts_at ? ' btn-primary' : ''}`}
                  aria-pressed={slot?.starts_at === x.starts_at} onClick={() => { setSlot(x); setAttempt(crypto.randomUUID()); }}>{timeLabel(x.starts_at)}</button>)}
              </div>
            </div>);
          })()}
        </>}
      </section>}

      {who && slot && <section className="w-card p w-sec" aria-label="Step 3: what">
        <small style={{ color: 'var(--ink3)', display: 'block' }}>Step 3</small>
        <label className="f" htmlFor="bk-topic" style={{ marginTop: 0 }}>What would you like to talk about?</label>
        <textarea id="bk-topic" className="input" rows={3} maxLength={500} value={topic} onChange={e => setTopic(e.target.value)}
          placeholder="e.g. The newsletter report shows the wrong numbers" />
        <label className="f" htmlFor="bk-ticket">Request number, if you have one (optional)</label>
        <input id="bk-ticket" className="input" value={ticket} onChange={e => setTicket(e.target.value)} placeholder="e.g. DS-2026-000123" />
        {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={busy || topic.trim().length < 3} onClick={book}>{busy ? 'Booking…' : 'Book this time'}</button>
          <span style={{ color: 'var(--ink2)', fontSize: 13 }}>{who.name} · {whenLabel(slot)}</span>
        </div>
      </section>}
    </>}

    <section className="w-card w-sec" aria-label="Your meetings">
      <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>Your meetings</h2>
      <MeetingList items={mine} scope="mine" onChange={loadMine} />
    </section>
  </div>;
}

/** Engineers: my week, time off, meetings with me, and recurring work. */
export function EngineerSchedule() {
  const [me, setMe] = useState<{ id: string; is_staff: boolean } | null>(null);
  const [tab, setTab] = useState<'meetings' | 'hours' | 'leave' | 'recurring'>('meetings');
  useEffect(() => { itsm<{ id: string; is_staff: boolean }>('admin/me').then(setMe).catch(() => setMe(null)); }, []);
  if (!me) return <div className="w-empty">Loading…</div>;
  const TABS = { meetings: 'Meetings', hours: 'My hours', leave: 'Time off', recurring: 'Recurring work' } as const;
  return <div style={{ maxWidth: 860 }}>
    <div className="w-hd"><div><h1>Schedule</h1><p>When colleagues can book you, your time off, and work that repeats.</p></div>
      <div className="act"><Link className="btn" href="/itsm">Engineering</Link></div></div>
    <div className="w-seg" role="tablist" style={{ marginBottom: 12 }}>
      {(Object.keys(TABS) as (keyof typeof TABS)[]).map(t => <a key={t} href="#" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''}
        onClick={e => { e.preventDefault(); setTab(t); }}>{TABS[t]}</a>)}
    </div>
    {tab === 'meetings' && <EngineerMeetings />}
    {tab === 'hours' && <MyHours personId={me.id} />}
    {tab === 'leave' && <TimeOff personId={me.id} />}
    {tab === 'recurring' && <RecurringWork />}
  </div>;
}

function EngineerMeetings() {
  const [items, setItems] = useState<Booking[] | null>(null);
  const load = useCallback(() => { itsm<{ items: Booking[] }>('schedule/bookings?scope=engineer').then(d => setItems(d.items)).catch(() => setItems([])); }, []);
  useEffect(() => { load(); }, [load]);
  return <section className="w-card"><MeetingList items={items} scope="engineer" onChange={load} /></section>;
}

function MyHours({ personId }: { personId: string }) {
  const [rows, setRows] = useState<{ on: boolean; starts: string; ends: string }[] | null>(null);
  const [zone, setZone] = useState('Asia/Colombo');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    itsm<Hours>(`schedule/hours/${encodeURIComponent(personId)}`).then(h => {
      setZone(h.time_zone);
      setRows(DAYS.map((_, i) => { const b = h.hours.find(x => x.weekday === i); return b ? { on: true, starts: b.starts, ends: b.ends } : { on: false, starts: '09:00', ends: '17:00' }; }));
    }).catch(e => setError(e.message));
  }, [personId]);
  const save = async () => {
    if (!rows) return;
    setMsg(''); setError('');
    try {
      await itsm(`schedule/hours/${encodeURIComponent(personId)}`, { method: 'PUT', json: { time_zone: zone,
        hours: rows.map((r, i) => ({ ...r, weekday: i })).filter(r => r.on).map(({ weekday, starts, ends }) => ({ weekday, starts, ends })) } });
      setMsg('Saved. Colleagues can now book you in these hours.');
    } catch (e) { setError((e as ItsmError).message); }
  };
  if (error && !rows) return <div className="w-err" role="alert">{error}</div>;
  if (!rows) return <div className="w-empty">Loading…</div>;
  const set = (i: number, patch: Partial<{ on: boolean; starts: string; ends: string }>) => setRows(rs => rs!.map((r, j) => j === i ? { ...r, ...patch } : r));
  return <section className="w-card p">
    <p style={{ marginBottom: 10, color: 'var(--ink2)' }}>Times are in <b>{zone}</b>. Leave a day off if you don&apos;t take calls that day.</p>
    {DAYS.map((d, i) => <div key={d} className="w-row" style={{ gap: 12 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 140 }}>
        <input type="checkbox" checked={rows[i].on} onChange={e => set(i, { on: e.target.checked })} />{d}</label>
      {rows[i].on ? <>
        <input className="input" type="time" aria-label={`${d} start`} value={rows[i].starts} onChange={e => set(i, { starts: e.target.value })} style={{ maxWidth: 130 }} />
        <span>to</span>
        <input className="input" type="time" aria-label={`${d} end`} value={rows[i].ends} onChange={e => set(i, { ends: e.target.value })} style={{ maxWidth: 130 }} />
      </> : <span style={{ color: 'var(--ink3)' }}>Not available</span>}
    </div>)}
    {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    {msg && <div className="w-hint" role="status" style={{ marginTop: 8 }}>{msg}</div>}
    <div style={{ marginTop: 12 }}><button className="btn btn-primary" onClick={save}>Save hours</button></div>
  </section>;
}

function TimeOff({ personId }: { personId: string }) {
  const [items, setItems] = useState<Leave[] | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = useCallback(() => { itsm<{ items: Leave[] }>(`schedule/leave/${encodeURIComponent(personId)}`).then(d => setItems(d.items)).catch(e => setError(e.message)); }, [personId]);
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    setError(''); setMsg('');
    try {
      const r = await itsm<{ bookings_during_leave: number }>(`schedule/leave/${encodeURIComponent(personId)}`, { method: 'POST',
        json: { starts_at: new Date(from).toISOString(), ends_at: new Date(to).toISOString(), reason } });
      setMsg(r.bookings_during_leave ? `Saved. You have ${r.bookings_during_leave} meeting(s) in that time: please move or cancel them.` : 'Saved. Nobody can book you in that time.');
      setFrom(''); setTo(''); setReason(''); load();
    } catch (e) { setError((e as ItsmError).message); }
  };
  const remove = async (id: string) => { await itsm(`schedule/leave/entry/${id}`, { method: 'DELETE' }).catch(e => setError(e.message)); load(); };
  return <>
    <section className="w-card p">
      <div className="w-form2">
        <div><label className="f" htmlFor="lv-from">From</label><input id="lv-from" className="input" type="datetime-local" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div><label className="f" htmlFor="lv-to">Until</label><input id="lv-to" className="input" type="datetime-local" value={to} onChange={e => setTo(e.target.value)} /></div>
      </div>
      <label className="f" htmlFor="lv-why">Note (only engineers see this)</label>
      <input id="lv-why" className="input" maxLength={200} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Annual leave" />
      {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      {msg && <div className="w-hint" role="status" style={{ marginTop: 8 }}>{msg}</div>}
      <div style={{ marginTop: 12 }}><button className="btn btn-primary" disabled={!from || !to} onClick={add}>Add time off</button></div>
    </section>
    <section className="w-card w-sec">
      {!items ? <div className="w-empty">Loading…</div> : !items.length ? <div className="w-empty" style={{ padding: 16 }}>No time off planned.</div>
        : items.map(l => <div key={l.id} className="w-row"><div className="t"><b>{whenLabel(l)}</b>{l.reason && <small>{l.reason}</small>}</div>
          <button className="btn" onClick={() => remove(l.id)}>Remove</button></div>)}
    </section>
  </>;
}

function RecurringWork() {
  const [items, setItems] = useState<Recurring[] | null>(null);
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [weekday, setWeekday] = useState(0);
  const [dom, setDom] = useState(1);
  const [error, setError] = useState('');
  const load = useCallback(() => { itsm<{ items: Recurring[] }>('schedule/recurring').then(d => setItems(d.items)).catch(e => setError(e.message)); }, []);
  useEffect(() => { load(); }, [load]);
  const add = async () => {
    setError('');
    try {
      await itsm('schedule/recurring', { method: 'POST', json: { title: title.trim(), request_type: 'scheduled_maintenance', frequency,
        ...(frequency === 'weekly' ? { weekday } : {}), ...(frequency === 'monthly' ? { day_of_month: dom } : {}) } });
      setTitle(''); load();
    } catch (e) { setError((e as ItsmError).message); }
  };
  const toggle = async (r: Recurring) => { await itsm(`schedule/recurring/${r.id}`, { method: 'PATCH', json: { active: !r.active } }).catch(e => setError(e.message)); load(); };
  const every = (r: Recurring) => r.frequency === 'daily' ? 'Every day' : r.frequency === 'weekly' ? `Every ${DAYS[r.weekday ?? 0]}` : `Monthly on day ${r.day_of_month}`;
  return <>
    <section className="w-card p">
      <p style={{ color: 'var(--ink2)', marginBottom: 8 }}>A ticket is opened automatically each time this work is due.</p>
      <label className="f" htmlFor="rc-title" style={{ marginTop: 0 }}>What needs doing?</label>
      <input id="rc-title" className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Check n8n workflow errors" />
      <div className="w-form2">
        <div><label className="f" htmlFor="rc-freq">How often</label>
          <select id="rc-freq" className="input" value={frequency} onChange={e => setFrequency(e.target.value as typeof frequency)}>
            <option value="daily">Every day</option><option value="weekly">Every week</option><option value="monthly">Every month</option></select></div>
        {frequency === 'weekly' && <div><label className="f" htmlFor="rc-day">On</label>
          <select id="rc-day" className="input" value={weekday} onChange={e => setWeekday(Number(e.target.value))}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>}
        {frequency === 'monthly' && <div><label className="f" htmlFor="rc-dom">Day of the month</label>
          <input id="rc-dom" className="input" type="number" min={1} max={28} value={dom} onChange={e => setDom(Number(e.target.value))} /></div>}
      </div>
      {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
      <div style={{ marginTop: 12 }}><button className="btn btn-primary" disabled={title.trim().length < 3} onClick={add}>Add recurring work</button></div>
    </section>
    <section className="w-card w-sec">
      {!items ? <div className="w-empty">Loading…</div> : !items.length ? <div className="w-empty" style={{ padding: 16 }}>Nothing recurring yet.</div>
        : items.map(r => <div key={r.id} className="w-row">
          <div className="t"><b>{r.title}</b><small>{every(r)} · next {new Date(r.next_due + 'T00:00:00').toLocaleDateString()}
            {r.last_ticket_reference ? <> · last <Link href={`/itsm/tickets/${encodeURIComponent(r.last_ticket_reference)}`}>{r.last_ticket_reference}</Link></> : null}</small>
            {r.last_error && <small style={{ color: 'var(--red, #c00)' }}>Stopped: {r.last_error}</small>}</div>
          <button className="btn" onClick={() => toggle(r)}>{r.active ? 'Pause' : 'Resume'}</button>
        </div>)}
    </section>
  </>;
}
