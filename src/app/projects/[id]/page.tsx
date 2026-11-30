import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Icon from '@/components/ui/Icon';
import { getProjectDetail } from '@/lib/work/data';
import { requireUserId } from '@/lib/work/session';
import { formatDuration, shortDate } from '@/lib/work/metrics';
import { Bar, HealthPill, Kpi, People } from '@/components/work/ui';
import ProjectView from '@/components/work/ProjectView';
import ProjectSettings from '@/components/work/ProjectSettings';
import { colorFor } from '@/components/ui/Avatar';

export const metadata: Metadata = { title: 'Project · DreamShift EMS' };

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  const data = await getProjectDetail(userId, id);
  if (!data) notFound();
  const { project: p, workspace } = data;
  const contributors = [...new Set(data.tasks.flatMap(t => t.assigneeIds))];
  const color = colorFor(workspace.name);

  return (
    <div className="page-wrapper">
      <Link href={`/projects/workspace/${workspace.id}`} className="w-crumb"><Icon name="left" size={16} />{workspace.name}</Link>
      <div className="w-hd">
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1>{p.name}</h1>
            {p.status === 'CLOSED' ? <span className="w-st todo">Closed</span> : <HealthPill health={p.health} />}
          </div>
          <p>{p.description || 'No description yet.'}</p>
        </div>
        <div className="act">
          <People ids={contributors} people={data.people} max={5} />
          <ProjectSettings project={p} workspaceId={workspace.id} />
        </div>
      </div>

      <div className="w-grid w-g4" style={{ marginBottom: 18 }}>
        <div className="w-card p w-kpi">
          <div className="l">Progress</div>
          <div className="v">{p.stats.progress}<small> %</small></div>
          <div style={{ marginTop: 8 }}><Bar value={p.stats.progress} color={color} /></div>
        </div>
        <Kpi label="Open tasks" value={p.stats.open} note={`${p.stats.done} done · ${p.stats.blocked} blocked`} />
        <Kpi label="Overdue" value={p.stats.overdue} tone={p.stats.overdue ? 'late' : undefined} note={p.deadline ? `Deadline ${shortDate(p.deadline)}` : 'No deadline set'} />
        <Kpi label="Time logged" value={formatDuration(p.stats.timeSpent)} note={`${contributors.length} contributor${contributors.length === 1 ? '' : 's'}`} />
      </div>

      <ProjectView data={data} />
    </div>
  );
}
