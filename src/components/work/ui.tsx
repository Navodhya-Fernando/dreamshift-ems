import Avatar, { colorFor } from '@/components/ui/Avatar';
import { dueLabel, HEALTH_LABEL } from '@/lib/work/metrics';
import type { Person, ProjectHealth, StatusOption } from '@/lib/work/types';
import './work.css';

const STATUS_LABEL: Record<string, string> = { TODO: 'To do', IN_PROGRESS: 'In progress', IN_REVIEW: 'In review', BLOCKED: 'Blocked', DONE: 'Done' };
const STATUS_TONE: Record<string, string> = { TODO: 'todo', IN_PROGRESS: 'progress', IN_REVIEW: 'review', BLOCKED: 'blocked', DONE: 'done' };

export function StatusPill({ status, statuses }: { status: string; statuses?: StatusOption[] }) {
  const label = statuses?.find(s => s.key === status)?.label || STATUS_LABEL[status] || status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
  return <span className={`w-st ${STATUS_TONE[status] || 'custom'}`}>{label}</span>;
}

const FLAG = <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5.5 20.5V4M5.5 4.5h11.2l-2.2 4 2.2 4H5.5" /></svg>;
export const PRIORITY_LABEL: Record<string, string> = { URGENT: 'Urgent', HIGH: 'High', MEDIUM: 'Normal', LOW: 'Low' };
export function PriorityFlag({ priority }: { priority: string }) {
  return <span className={`w-pr ${priority}`}>{FLAG}{PRIORITY_LABEL[priority] || priority}</span>;
}

export function Due({ date, status }: { date?: string; status: string }) {
  const d = dueLabel(date, status);
  return <span className={`w-due ${d.tone}`}>{d.text}</span>;
}

export function People({ ids, people, max = 4 }: { ids: string[]; people: Map<string, Person> | Person[]; max?: number }) {
  const map = people instanceof Map ? people : new Map(people.map(p => [p.id, p]));
  const shown = ids.slice(0, max);
  if (!ids.length) return <span className="w-due">Unassigned</span>;
  return (
    <span className="w-avs" aria-label={ids.map(id => map.get(id)?.name || 'Unknown').join(', ')}>
      {shown.map(id => <Avatar key={id} name={map.get(id)?.name || '?'} seed={map.get(id)?.email || id} />)}
      {ids.length > max && <span className="more">+{ids.length - max}</span>}
    </span>
  );
}

export function Ring({ value, label }: { value: number; label?: string }) {
  const C = 2 * Math.PI * 18;
  const color = value >= 80 ? 'var(--green)' : value >= 60 ? 'var(--orange)' : 'var(--red)';
  return (
    <span className="w-ring" role="img" aria-label={label || `${value} out of 100`}>
      <svg viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="18" fill="none" stroke="var(--well)" strokeWidth="5" /><circle cx="22" cy="22" r="18" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(C * value) / 100} ${C}`} /></svg>
      <b>{value}</b>
    </span>
  );
}

export function Bar({ value, color }: { value: number; color?: string }) {
  return <div className="w-bar" role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} /></div>;
}

const HEALTH_TONE: Record<ProjectHealth, string> = { ON_TRACK: 'done', AT_RISK: 'custom', OFF_TRACK: 'blocked', COMPLETE: 'progress' };
export function HealthPill({ health }: { health: ProjectHealth }) {
  return <span className={`w-st ${HEALTH_TONE[health]}`}>{HEALTH_LABEL[health]}</span>;
}

export function WorkspaceMark({ name, size = 40 }: { name: string; size?: number }) {
  const c = colorFor(name);
  return <span className="w-ws-mark" style={{ width: size, height: size, borderRadius: size * 0.28, display: 'grid', placeItems: 'center', flex: 'none', color: '#fff', fontWeight: 700, fontSize: size * 0.4, background: `linear-gradient(160deg, ${c}, color-mix(in srgb, ${c} 78%, #000))`, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.35), 0 4px 10px rgba(0,0,0,.12)' }} aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>;
}

export function Kpi({ label, value, unit, note, tone }: { label: string; value: React.ReactNode; unit?: string; note?: React.ReactNode; tone?: 'late' }) {
  return (
    <div className="w-card p w-kpi">
      <div className="l">{label}</div>
      <div className="v" style={tone === 'late' ? { color: 'var(--red)' } : undefined}>{value}{unit && <small> {unit}</small>}</div>
      {note !== undefined && <div className="n">{note}</div>}
    </div>
  );
}
