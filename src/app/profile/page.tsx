import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Icon from '@/components/ui/Icon';
import { colorFor, initialsOf } from '@/components/ui/Avatar';
import { requireUserId } from '@/lib/work/session';
import { getProfile } from '@/lib/work/mine';
import { formatDuration } from '@/lib/work/metrics';
import { Kpi } from '@/components/work/ui';
import SignOutButton from '@/components/work/SignOutButton';

export const metadata: Metadata = { title: 'Profile · DreamShift EMS' };
const ROLE: Record<string, string> = { OWNER: 'Owner', ADMIN: 'Company admin', Admin: 'Company admin', WORKSPACE_ADMIN: 'Workspace admin', EMPLOYEE: 'Member' };
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) : '—');
function tenure(iso?: string) {
  if (!iso) return '';
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / (30.44 * 86_400_000)));
  const y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y} year${y === 1 ? '' : 's'}` : '', r ? `${r} month${r === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ') || 'Just joined';
}

export default async function ProfilePage() {
  const userId = await requireUserId();
  const data = await getProfile(userId);
  if (!data) notFound();
  const { me, work } = data;
  const now = new Date();
  const contractDays = me.contractEnds ? Math.ceil((Date.parse(me.contractEnds) - now.getTime()) / 86_400_000) : null;

  return (
    <div className="page-wrapper">
      <section className="w-card w-prof">
        <span className="w-prof-av" style={me.image ? { backgroundImage: `url(${JSON.stringify(me.image)})` } : { background: colorFor(me.email) }}>{!me.image && initialsOf(me.name)}</span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <h1>{me.name}</h1>
          <p>{me.title || 'Team member'} · <span className="w-tag">{ROLE[me.role] || me.role}</span></p>
          <p className="w-prof-meta">
            <span><Icon name="chat" size={14} />{me.email}</span>
            {me.joined && <span><Icon name="calendar" size={14} />Joined {day(me.joined)} · {tenure(me.joined)}</span>}
            {me.linkedin && <a href={me.linkedin} target="_blank" rel="noreferrer"><Icon name="link" size={14} />LinkedIn</a>}
          </p>
        </div>
        <div className="act" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><Link href="/settings" className="btn"><Icon name="settings" size={16} />Edit in Settings</Link><SignOutButton /></div>
      </section>

      <div className="w-grid w-g4 w-sec">
        <Kpi label="Open tasks" value={work.open} tone={work.overdue ? 'late' : undefined} note={work.overdue ? `${work.overdue} overdue` : 'Nothing overdue'} />
        <Kpi label="Completed" value={work.doneRecent} note="In the last 14 days" />
        <Kpi label="Logged this week" value={formatDuration(work.loggedWeek)} note={<Link href="/time" style={{ textDecoration: 'underline' }}>Open timesheet</Link>} />
        <Kpi label="Contract" value={contractDays === null ? 'Ongoing' : contractDays < 0 ? 'Ended' : `${contractDays} days`} note={me.contractEnds ? `Ends ${day(me.contractEnds)}` : 'No end date set'} tone={contractDays !== null && contractDays < 30 ? 'late' : undefined} />
      </div>

      <div className="w-split w-sec">
        <section className="w-card">
          <div className="w-ch"><h2>Workspaces</h2><span className="w-due">{data.workspaces.length}</span></div>
          {data.workspaces.length ? data.workspaces.map(w => (
            <Link key={w.id} href={`/projects/workspace/${w.id}`} className="w-row">
              <span className="w-dot" style={{ background: colorFor(w.name) }} /><span className="t"><b>{w.name}</b></span><span className="w-tag">{ROLE[w.role] || w.role}</span>
            </Link>
          )) : <div className="w-empty">Not a member of any workspace yet.</div>}
        </section>
        <section className="w-card">
          <div className="w-ch"><h2>Role history</h2></div>
          <ol className="w-timeline">
            {data.history.map((h, i) => (
              <li key={i} className={!h.to && i === 0 ? 'now' : ''}><b>{h.title}</b><small>{day(h.from)} – {h.to ? day(h.to) : 'present'}</small>{h.note && <small>{h.note}</small>}</li>
            ))}
          </ol>
        </section>
      </div>
      <p className="text-muted w-sec" style={{ fontSize: 12.5 }}>Your name, title, role, join date and contract are kept by an administrator. Change your email, LinkedIn and photo in Settings.</p>
    </div>
  );
}
