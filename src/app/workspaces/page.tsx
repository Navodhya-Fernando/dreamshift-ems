import Link from 'next/link';
import type { Metadata } from 'next';
import { getWorkspaceDirectory } from '@/lib/work/data';
import { requireUserId } from '@/lib/work/session';
import { formatDuration, scoreLabel } from '@/lib/work/metrics';
import { Bar, People, Ring, WorkspaceMark } from '@/components/work/ui';
import { NewWorkspaceButton } from '@/components/work/CreateDialogs';
import { colorFor } from '@/components/ui/Avatar';

export const metadata: Metadata = { title: 'Workspaces · DreamShift EMS' };

export default async function WorkspacesPage() {
  const userId = await requireUserId();
  const { workspaces, people } = await getWorkspaceDirectory(userId);
  const byId = new Map(people.map(p => [p.id, p]));

  return (
    <div className="page-wrapper">
      <div className="w-hd">
        <div>
          <h1>Workspaces</h1>
          <p>Each workspace has its own members, projects and weekly report.</p>
        </div>
        <div className="act">
          <Link href="/projects" className="btn">All projects</Link>
          <NewWorkspaceButton />
        </div>
      </div>

      {workspaces.length === 0 ? (
        <div className="w-card w-empty"><b>No workspaces yet</b>Create one for each team or department, then add projects to it.</div>
      ) : (
        <div className="w-grid w-g2">
          {workspaces.map(w => {
            const owner = w.ownerId ? byId.get(w.ownerId)?.name : undefined;
            return (
              <Link key={w.id} href={`/projects/workspace/${w.id}`} className="w-card w-ws" aria-label={`${w.name}: health ${w.healthScore}, ${w.stats.open} open tasks`}>
                <div className="top">
                  <WorkspaceMark name={w.name} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h2>{w.name}</h2>
                    <span className="w-due">{w.projectCount} project{w.projectCount === 1 ? '' : 's'} · {w.memberIds.length} member{w.memberIds.length === 1 ? '' : 's'}</span>
                  </div>
                  <Ring value={w.healthScore} label={`Health ${w.healthScore} of 100, ${scoreLabel(w.healthScore)}`} />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}><span className="text-muted">Progress</span><b className="num">{w.stats.progress}%</b></div>
                  <Bar value={w.stats.progress} color={colorFor(w.name)} />
                </div>
                <div className="st3">
                  <div><b>{w.stats.open}</b><span>Open tasks</span></div>
                  <div><b style={w.stats.overdue ? { color: 'var(--red)' } : undefined}>{w.stats.overdue}</b><span>Overdue</span></div>
                  <div><b>{formatDuration(w.stats.timeSpent).replace(/ \d+m$/, '')}</b><span>Logged</span></div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <People ids={w.memberIds} people={byId} max={6} />
                  {owner && <span className="w-due">Owner: {owner.split(' ')[0]}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
