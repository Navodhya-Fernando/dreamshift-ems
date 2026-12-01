import Link from 'next/link';
import type { Metadata } from 'next';
import Avatar, { colorFor } from '@/components/ui/Avatar';
import { requireUser } from '@/lib/work/session';
import { getAnalytics } from '@/lib/work/mine';
import { formatDuration } from '@/lib/work/metrics';
import { normalizePlatformRole } from '@/lib/roles';
import { Kpi } from '@/components/work/ui';

export const metadata: Metadata = { title: 'Analytics · DreamShift EMS' };
const RANGES = [[7, 'Last 7 days'], [28, 'Last 4 weeks'], [90, 'Last 90 days']] as const;
const h = (s: number) => (s / 3600).toFixed(1);

function Bars({ items, unit, label }: { items: { key: string; value: number; label: string; hint: string }[]; unit: (n: number) => string; label: string }) {
  const max = Math.max(1, ...items.map(i => i.value));
  return (
    <div className="w-bars" role="img" aria-label={label} style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map(i => (
        <div key={i.key} className="w-barcol" title={`${i.hint}: ${unit(i.value)}`}>
          <span className="v">{i.value ? unit(i.value) : ''}</span>
          <i style={{ height: `${Math.max(i.value ? 3 : 0, (i.value / max) * 100)}%` }} />
          <span className="l">{i.label}</span>
        </div>
      ))}
    </div>
  );
}

function Split({ rows, total }: { rows: { name: string; workspace: string; seconds: number; extra?: string }[]; total: number }) {
  if (!rows.length) return <div className="w-empty">No time logged in this period.</div>;
  return <>{rows.map(r => (
    <div key={r.name + r.workspace} className="w-row">
      <span className="w-dot" style={{ background: colorFor(r.workspace || r.name) }} />
      <span className="t"><b>{r.name}</b><small>{r.workspace}{r.extra ? ` · ${r.extra}` : ''}</small></span>
      <span style={{ width: 140 }} className="w-hide-sm"><span className="w-bar"><i style={{ width: `${(r.seconds / Math.max(1, total)) * 100}%`, background: colorFor(r.workspace || r.name) }} /></span></span>
      <span className="num" style={{ width: 70, textAlign: 'right' }}><b>{formatDuration(r.seconds)}</b></span>
      <span className="num w-due" style={{ width: 40, textAlign: 'right' }}>{Math.round((r.seconds / Math.max(1, total)) * 100)}%</span>
    </div>
  ))}</>;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await requireUser();
  const { days: raw } = await searchParams;
  const days = [7, 28, 90].includes(Number(raw)) ? Number(raw) : 28;
  const manager = ['ADMIN', 'OWNER', 'WORKSPACE_ADMIN'].includes(normalizePlatformRole(user.role));
  const a = await getAnalytics(user.id, days, manager);
  const weekly = days > 14;
  const series = weekly
    ? Object.values(a.myDaily.reduce<Record<string, { key: string; value: number; label: string; hint: string }>>((acc, d, i) => {
        const k = String(Math.floor(i / 7)); const start = new Date(a.myDaily[Number(k) * 7].day);
        acc[k] ??= { key: k, value: 0, label: start.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), hint: `Week of ${start.toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}` };
        acc[k].value += d.seconds; return acc;
      }, {}))
    : a.myDaily.map(d => { const dt = new Date(`${d.day}T12:00:00Z`); return { key: d.day, value: d.seconds, label: dt.toLocaleDateString(undefined, { weekday: 'short' }), hint: dt.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }) }; });

  return (
    <div className="page-wrapper">
      <div className="w-hd">
        <div><h1>Analytics</h1><p>Where time goes and what gets delivered{manager ? ', for you and the team' : ''}.</p></div>
        <div className="act w-seg" role="group" aria-label="Period">
          {RANGES.map(([d, label]) => <Link key={d} href={`/analytics?days=${d}`} className={d === days ? 'on' : ''} aria-current={d === days ? 'page' : undefined}>{label}</Link>)}
        </div>
      </div>

      <h2 className="w-h2">You</h2>
      <div className="w-grid w-g4" style={{ marginBottom: 16 }}>
        <Kpi label="Hours logged" value={formatDuration(a.mine.seconds)} note={`${h(a.mine.seconds / Math.max(1, Math.round(days * 5 / 7)))} h per working day`} />
        <Kpi label="Tasks completed" value={a.mine.done} note={`in the ${RANGES.find(r => r[0] === days)![1].toLowerCase()}`} />
        <Kpi label="On time" value={a.mine.onTimeRate === null ? '—' : `${a.mine.onTimeRate}%`} note="Done by the due date" />
        <Kpi label="Open now" value={a.mine.open} tone={a.mine.overdue ? 'late' : undefined} note={a.mine.overdue ? `${a.mine.overdue} overdue` : 'Nothing overdue'} />
      </div>
      <div className="w-split">
        <section className="w-card"><div className="w-ch"><h2>{weekly ? 'Hours per week' : 'Hours per day'}</h2></div><div className="p"><Bars items={series} unit={n => `${h(n)}h`} label={`Your hours per ${weekly ? 'week' : 'day'}`} /></div></section>
        <section className="w-card"><div className="w-ch"><h2>Completed per week</h2><span className="w-due">last 8 weeks</span></div><div className="p">
          {a.myDonePerWeek.length ? <Bars items={a.myDonePerWeek.map(w => ({ key: w.week, value: w.done, label: w.week.includes('W') ? w.week.split('-')[1] : new Date(w.week).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }), hint: `${w.onTime} of ${w.done} on time, week ${w.week}` }))} unit={n => String(n)} label="Tasks completed per week" /> : <div className="w-empty">No completed tasks yet.</div>}
        </div></section>
      </div>
      <section className="w-card w-sec"><div className="w-ch"><h2>Your time by project</h2></div><Split rows={a.myByProject} total={a.mine.seconds} /></section>

      {a.team && <>
        <h2 className="w-h2 w-sec" style={{ marginTop: 28 }}>Team</h2>
        <section className="w-card">
          <div className="w-ch"><h2>Who is working on what</h2><span className="w-due">{formatDuration(a.team.seconds)} logged by {a.team.people.filter(p => p.seconds).length} people</span></div>
          <div className="w-scroll"><table className="w-tbl" style={{ minWidth: 760 }}>
            <thead><tr><th>Person</th><th>Most time on</th><th className="r">Hours</th><th className="r">Done</th><th className="r">Open</th><th className="r">Overdue</th></tr></thead>
            <tbody>{a.team.people.map(p => (
              <tr key={p.id}>
                <td><span style={{ display: 'flex', gap: 10, alignItems: 'center' }}><Avatar name={p.name} seed={p.email} /><span><b className="nm">{p.name}</b>{p.title && <small className="w-due" style={{ display: 'block' }}>{p.title}</small>}</span></span></td>
                <td>{p.topProject || <span className="w-due">—</span>}</td>
                <td className="r num"><b>{h(p.seconds)}</b></td>
                <td className="r num">{p.done}</td>
                <td className="r num">{p.open}</td>
                <td className="r num" style={p.overdue ? { color: 'var(--red)', fontWeight: 650 } : undefined}>{p.overdue}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
        <section className="w-card w-sec"><div className="w-ch"><h2>Team time by project</h2></div><Split rows={a.team.byProject.map(p => ({ ...p, extra: `${p.people} ${p.people === 1 ? 'person' : 'people'}` }))} total={a.team.seconds} /></section>
        <p className="text-muted w-sec" style={{ fontSize: 12.5 }}>Hours come from timer and manual time entries. Done counts tasks completed in the period; open and overdue are as of now. A task shared by several people counts for each of them.</p>
      </>}
    </div>
  );
}
