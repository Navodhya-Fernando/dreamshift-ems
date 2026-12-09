"use client";
/** Access: role groups with permissions and members, plus per-person exceptions. Plain words throughout. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { fmtDate, fmtWhen, itsm, ItsmError } from './api';

type Permission = { code: string; label: string; description: string; privileged: boolean };
type Group = { code: string; name: string; description: string; built_in: boolean; permissions: string[]; members: number };
type Member = { id: string; name: string; email: string; active: boolean; added_at: string };
type Person = { _id: string; name: string; email: string; designation?: string };
type Policy = { id: string; target: string; effect: 'allow' | 'deny'; reason: string; expires_at: string | null; active: boolean };
type PersonAccess = { person: { id: string; name: string; email: string }; groups: string[]; permissions: string[]; can_read_articles_for: string[]; policies: Policy[] };
type Audit = { id: number; actor_name: string | null; action: string; target: string; at: string };

const ACTION: Record<string, string> = {
  'group.created': 'created group', 'group.updated': 'changed group', 'group.deleted': 'deleted group',
  'member.added': 'added someone to', 'member.removed': 'removed someone from', 'policy.added': 'added an exception for', 'policy.removed': 'removed an exception for',
};

function usePeople() {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => { fetch('/api/users', { cache: 'no-store' }).then(r => r.json()).then(d => setPeople(d?.data || [])).catch(() => {}); }, []);
  return people;
}

function PersonPicker({ people, onPick, label }: { people: Person[]; onPick: (p: Person) => void; label: string }) {
  const [q, setQ] = useState('');
  const hits = q.length < 2 ? [] : people.filter(p => `${p.name} ${p.email} ${p.designation || ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 6);
  return <div style={{ position: 'relative' }}>
    <input className="input" placeholder={label} aria-label={label} value={q} onChange={e => setQ(e.target.value)} />
    {hits.length > 0 && <div className="w-card" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, marginTop: 4 }}>
      {hits.map(p => <button key={p._id} type="button" className="w-row" style={{ width: '100%', textAlign: 'left', background: 'none', border: 0 }}
        onClick={() => { onPick(p); setQ(''); }}><div className="t"><b>{p.name}</b><small>{p.designation || p.email}</small></div></button>)}
    </div>}
  </div>;
}

function GroupPanel({ g, perms, people, reload }: { g: Group; perms: Permission[]; people: Person[]; reload: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => itsm<{ items: Member[] }>(`admin/iam/groups/${g.code}/members`).then(d => setMembers(d.items)).catch(e => setError(e.message)), [g.code]);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setError(''); try { await fn(); await load(); reload(); } catch (e) { setError((e as ItsmError).message); } };
  const toggle = (code: string) => run(() => itsm(`admin/iam/groups/${g.code}`, { method: 'PATCH',
    json: { permissions: g.permissions.includes(code) ? g.permissions.filter(x => x !== code) : [...g.permissions, code] } }));
  const add = (p: Person) => run(async () => {
    const r = await fetch('/api/itsm/access/members', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ group: g.code, userId: p._id }) });
    if (!r.ok) { const d = await r.json().catch(() => ({})); throw new ItsmError(d?.error?.message || d?.error || 'Could not add', r.status); }
  });
  return <section className="w-card p w-sec" aria-label={g.name}>
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <div><h2 style={{ fontSize: 17, fontWeight: 700 }}>{g.name}</h2><p style={{ color: 'var(--ink3)', fontSize: 13 }}>{g.description || `Group code: ${g.code}`}</p></div>
      {!g.built_in && <button className="btn btn-ghost" onClick={() => run(() => itsm(`admin/iam/groups/${g.code}`, { method: 'DELETE' }))}>Delete group</button>}
    </div>
    <h3 style={{ fontSize: 13, fontWeight: 650, margin: '12px 0 6px' }}>What this group can do</h3>
    {perms.map(p => <label key={p.code} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '4px 0' }}>
      <input type="checkbox" checked={g.permissions.includes(p.code)} onChange={() => toggle(p.code)} />
      <span><b>{p.label}</b><br /><small style={{ color: 'var(--ink3)' }}>{p.description}</small></span>
    </label>)}
    <p className="w-hint">Members can also read help articles marked for <b>{g.name}</b>.</p>
    <h3 style={{ fontSize: 13, fontWeight: 650, margin: '12px 0 6px' }}>People</h3>
    <PersonPicker people={people} onPick={add} label="Add a person: type a name" />
    {error && <div className="w-err" role="alert" style={{ marginTop: 8 }}>{error}</div>}
    {members?.length === 0 && <div className="w-empty" style={{ padding: 12 }}>Nobody in this group yet.</div>}
    {members?.map(m => <div key={m.id} className="w-row">
      <div className="t"><b>{m.name}</b><small>{m.email} · added {fmtDate(m.added_at)}</small></div>
      <button className="btn btn-ghost" onClick={() => run(() => itsm(`admin/iam/groups/${g.code}/members/${m.id}`, { method: 'DELETE' }))}>Remove</button>
    </div>)}
  </section>;
}

function PersonPanel({ person, perms, groups }: { person: Person; perms: Permission[]; groups: Group[] }) {
  const [a, setA] = useState<PersonAccess | null>(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [effect, setEffect] = useState<'allow' | 'deny'>('deny');
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const load = useCallback(() => itsm<PersonAccess>(`admin/iam/people/${person._id}/access`).then(setA)
    .catch(e => setError(e.status === 404 ? 'This person has not used the service desk yet. Add them to a group first.' : e.message)), [person._id]);
  useEffect(() => { load(); }, [load]);
  const targets = [...perms.map(p => [p.code, p.label] as const), ...groups.map(g => [`audience:${g.code}`, `Read articles for ${g.name}`] as const)];
  const label = (t: string) => targets.find(x => x[0] === t)?.[1] || t;
  const add = async () => {
    setError('');
    try { await itsm(`admin/iam/people/${person._id}/policies`, { method: 'POST', json: { target, effect, reason, expires_at: until ? `${until}T23:59:59Z` : null } }); setTarget(''); setReason(''); setUntil(''); load(); }
    catch (e) { setError((e as ItsmError).message); }
  };
  return <section className="w-card p w-sec" aria-label={`Access for ${person.name}`}>
    <h2 style={{ fontSize: 17, fontWeight: 700 }}>{person.name}</h2>
    {error && <div className="w-err" role="alert">{error}</div>}
    {a && <>
      <p style={{ margin: '6px 0' }}><b>Groups:</b> {a.groups.length ? a.groups.map(c => groups.find(g => g.code === c)?.name || c).join(', ') : 'none'}</p>
      <p style={{ margin: '6px 0' }}><b>Can:</b> {a.permissions.length ? a.permissions.map(label).join(', ') : 'use the service desk as an employee'}</p>
      <h3 style={{ fontSize: 13, fontWeight: 650, margin: '12px 0 6px' }}>Exceptions for this person</h3>
      {a.policies.length === 0 && <div className="w-empty" style={{ padding: 8 }}>None.</div>}
      {a.policies.map(p => <div key={p.id} className="w-row">
        <span className={`w-st ${p.effect === 'deny' ? 'blocked' : 'done'}`}>{p.effect === 'deny' ? 'Blocked' : 'Allowed'}</span>
        <div className="t"><b>{label(p.target)}</b><small>{p.reason || 'No reason given'}{p.expires_at ? ` · until ${fmtDate(p.expires_at)}` : ''}{!p.active ? ' · expired' : ''}</small></div>
        <button className="btn btn-ghost" onClick={() => itsm(`admin/iam/policies/${p.id}`, { method: 'DELETE' }).then(load)}>Remove</button>
      </div>)}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8, marginTop: 10 }}>
        <select className="input" value={effect} onChange={e => setEffect(e.target.value as 'allow' | 'deny')} aria-label="Allow or block">
          <option value="deny">Block</option><option value="allow">Allow</option></select>
        <select className="input" value={target} onChange={e => setTarget(e.target.value)} aria-label="What">
          <option value="">Choose what…</option>{targets.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <input className="input" type="date" value={until} onChange={e => setUntil(e.target.value)} aria-label="Until (optional)" />
        <input className="input" placeholder="Reason" value={reason} onChange={e => setReason(e.target.value)} aria-label="Reason" />
      </div>
      <button className="btn btn-primary" style={{ marginTop: 8 }} disabled={!target} onClick={add}>Add exception</button>
      <p className="w-hint">Blocking always wins over a group. Leave the date empty for no end date.</p>
    </>}
  </section>;
}

export default function Access() {
  const [perms, setPerms] = useState<Permission[]>([]);
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [tab, setTab] = useState<'groups' | 'people' | 'history'>('groups');
  const [person, setPerson] = useState<Person | null>(null);
  const [error, setError] = useState<ItsmError | null>(null);
  const [newGroup, setNewGroup] = useState('');
  const people = usePeople();
  const reload = useCallback(() => {
    itsm<{ items: Group[] }>('admin/iam/groups').then(d => setGroups(d.items)).catch(setError);
    itsm<{ items: Audit[] }>('admin/iam/audit').then(d => setAudit(d.items)).catch(() => {});
  }, []);
  useEffect(() => { itsm<{ items: Permission[] }>('admin/iam/permissions').then(d => setPerms(d.items)).catch(setError); reload(); }, [reload]);
  const code = useMemo(() => newGroup.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^(\d)/, 'g_$1'), [newGroup]);

  if (error?.status === 403) return <div className="w-card p"><div className="w-err">Only service desk admins can manage access.</div></div>;
  return <div style={{ maxWidth: 920 }}>
    <div className="w-hd"><div><h1>Access</h1><p>Job titles don&apos;t grant anything. People get access through groups, plus exceptions for one person.</p></div>
      <div className="act"><Link className="btn" href="/itsm">Engineering</Link></div></div>
    <div className="w-seg" role="tablist" style={{ marginBottom: 12 }}>
      {(['groups', 'people', 'history'] as const).map(t => <a key={t} href="#" role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''}
        onClick={e => { e.preventDefault(); setTab(t); }}>{t === 'groups' ? 'Groups' : t === 'people' ? 'One person' : 'History'}</a>)}
    </div>
    {tab === 'groups' && <>
      <div className="w-card p" style={{ display: 'flex', gap: 8 }}>
        <input className="input" placeholder="New group name, e.g. Sales management" value={newGroup} onChange={e => setNewGroup(e.target.value)} aria-label="New group name" />
        <button className="btn btn-primary" disabled={code.length < 2} onClick={() => itsm('admin/iam/groups', { method: 'POST', json: { code, name: newGroup.trim() } })
          .then(() => { setNewGroup(''); reload(); }).catch(e => setError(e))}>Create group</button>
      </div>
      {!groups ? <div className="w-empty">Loading…</div> : groups.map(g => <GroupPanel key={g.code} g={g} perms={perms} people={people} reload={reload} />)}
    </>}
    {tab === 'people' && <>
      <div className="w-card p"><PersonPicker people={people} onPick={setPerson} label="Find a person" /></div>
      {person && groups && <PersonPanel key={person._id} person={person} perms={perms} groups={groups} />}
    </>}
    {tab === 'history' && <div className="w-card">
      {audit.length === 0 ? <div className="w-empty">No changes yet.</div> : audit.map(a => <div key={a.id} className="w-row">
        <div className="t"><b>{a.actor_name || 'Someone'} {ACTION[a.action] || a.action} {a.target}</b><small>{fmtWhen(a.at)}</small></div></div>)}
    </div>}
    {error && error.status !== 403 && <div className="w-err" role="alert">{error.message}</div>}
  </div>;
}
