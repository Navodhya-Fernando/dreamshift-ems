"use client";
import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import Avatar, { colorFor } from '@/components/ui/Avatar';
import { formatDuration, shortDate } from '@/lib/work/metrics';
import type { Person, ProjectSummary } from '@/lib/work/types';
import { Bar, HealthPill } from './ui';
import { NewProjectButton } from './CreateDialogs';

type Group = { id: string; name: string; projects: ProjectSummary[] };
const KEY = 'ems:project-favourites';
const read = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; } };
let cache: string[] | null = null;
const listeners = new Set<() => void>();
const favStore = {
  subscribe: (f: () => void) => { listeners.add(f); return () => listeners.delete(f); },
  get: () => (cache ??= read()),
  set: (next: string[]) => { cache = next; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ } listeners.forEach(f => f()); },
};
const EMPTY: string[] = [];

export default function ProjectsDirectory({ groups, people }: { groups: Group[]; people: Person[] }) {
  const favs = useSyncExternalStore(favStore.subscribe, favStore.get, () => EMPTY);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'active' | 'closed' | 'all'>('active');
  const [ws, setWs] = useState('all');
  const byId = useMemo(() => new Map(people.map(p => [p.id, p])), [people]);
  const match = (p: ProjectSummary) => (show === 'all' || (show === 'active' ? p.status === 'ACTIVE' : p.status === 'CLOSED')) && (!q || p.name.toLowerCase().includes(q.toLowerCase()));
  const shown = groups.filter(g => ws === 'all' || g.id === ws).map(g => ({ ...g, projects: g.projects.filter(match) })).filter(g => g.projects.length);
  const starred = groups.flatMap(g => g.projects.map(p => ({ p, g }))).filter(({ p }) => favs.includes(p.id) && match(p));
  const total = groups.reduce((n, g) => n + g.projects.filter(p => p.status === 'ACTIVE').length, 0);
  const toggle = (id: string) => favStore.set(favs.includes(id) ? favs.filter(x => x !== id) : [...favs, id]);

  const table = (rows: { p: ProjectSummary; g: Group }[]) => (
    <div className="w-scroll">
      <table className="w-tbl" style={{ minWidth: 820 }}>
        <thead><tr><th style={{ width: 36 }} /><th>Project</th><th>Status</th><th>Owner</th><th style={{ width: 180 }}>Progress</th><th className="r">Open</th><th className="r">Logged</th><th className="r">Deadline</th></tr></thead>
        <tbody>{rows.map(({ p, g }) => {
          const owner = p.ownerId ? byId.get(p.ownerId) : undefined;
          return (
            <tr key={p.id}>
              <td><button type="button" className={`w-star${favs.includes(p.id) ? ' on' : ''}`} aria-pressed={favs.includes(p.id)} aria-label={favs.includes(p.id) ? `Unstar ${p.name}` : `Star ${p.name}`} onClick={() => toggle(p.id)}>★</button></td>
              <td><Link className="nm" href={`/projects/${p.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><span className="w-dot" style={{ background: colorFor(g.name) }} />{p.name}</Link></td>
              <td>{p.status === 'CLOSED' ? <span className="w-st todo">Closed</span> : <HealthPill health={p.health} />}</td>
              <td>{owner ? <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', whiteSpace: 'nowrap' }}><Avatar name={owner.name} seed={owner.email} />{owner.name.split(' ')[0]}</span> : <span className="w-due">—</span>}</td>
              <td><div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><div style={{ flex: 1 }}><Bar value={p.stats.progress} color={colorFor(g.name)} /></div><span className="num" style={{ width: 36, textAlign: 'right', fontSize: 12.5 }}>{p.stats.progress}%</span></div></td>
              <td className="r num">{p.stats.open}{p.stats.overdue > 0 && <span style={{ color: 'var(--red)' }}> · {p.stats.overdue} late</span>}</td>
              <td className="r num">{formatDuration(p.stats.timeSpent)}</td>
              <td className="r" style={{ whiteSpace: 'nowrap' }}>{shortDate(p.deadline)}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );

  return <>
    <div className="w-hd">
      <div><h1>Projects</h1><p>{total} active project{total === 1 ? '' : 's'} across {groups.length} workspace{groups.length === 1 ? '' : 's'}</p></div>
      <div className="act"><Link href="/workspaces" className="btn"><Icon name="workspaces" size={16} />Workspaces</Link>{groups[0] && <NewProjectButton workspaceId={ws !== 'all' ? ws : groups[0].id} primary />}</div>
    </div>
    <div className="w-tools">
      <input className="w-search" type="search" placeholder="Find a project" value={q} onChange={e => setQ(e.target.value)} aria-label="Find a project" />
      <select className="w-select" value={ws} onChange={e => setWs(e.target.value)} aria-label="Workspace"><option value="all">All workspaces</option>{groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
      <select className="w-select" value={show} onChange={e => setShow(e.target.value as typeof show)} aria-label="Status"><option value="active">Active</option><option value="closed">Closed</option><option value="all">All</option></select>
    </div>
    <div style={{ display: 'grid', gap: 16 }}>
      {starred.length > 0 && <section className="w-card"><div className="w-ch"><h2>★ Starred</h2></div>{table(starred)}</section>}
      {shown.map(g => (
        <section key={g.id} className="w-card">
          <div className="w-ch"><span className="w-dot" style={{ background: colorFor(g.name) }} /><h2><Link href={`/projects/workspace/${g.id}`}>{g.name}</Link></h2><span className="w-due">{g.projects.length}</span></div>
          {table(g.projects.map(p => ({ p, g })))}
        </section>
      ))}
      {shown.length === 0 && <div className="w-card w-empty"><b>No projects found</b>Try another filter, or create a project in a workspace.</div>}
    </div>
  </>;
}
