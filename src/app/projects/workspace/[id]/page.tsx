import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Icon from '@/components/ui/Icon';
import { getWorkspaceDetail } from '@/lib/work/data';
import { requireUserId } from '@/lib/work/session';
import { formatDuration, scoreLabel } from '@/lib/work/metrics';
import { Kpi, WorkspaceMark } from '@/components/work/ui';
import { NewProjectButton } from '@/components/work/CreateDialogs';
import WorkspaceTabs from '@/components/work/WorkspaceTabs';

export const metadata: Metadata = { title: 'Workspace · DreamShift EMS' };

export default async function WorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  const data = await getWorkspaceDetail(userId, id);
  if (!data) notFound();
  const w = data.workspace;

  return (
    <div className="page-wrapper">
      <Link href="/workspaces" className="w-crumb"><Icon name="left" size={16} />Workspaces</Link>
      <div className="w-hd">
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', minWidth: 0 }}>
          <WorkspaceMark name={w.name} size={44} />
          <div style={{ minWidth: 0 }}>
            <h1>{w.name}</h1>
            <p>{w.projectCount} project{w.projectCount === 1 ? '' : 's'} · {w.memberIds.length} member{w.memberIds.length === 1 ? '' : 's'}</p>
          </div>
        </div>
        <div className="act"><NewProjectButton workspaceId={w.id} primary /></div>
      </div>

      <div className="w-grid w-g4" style={{ marginBottom: 18 }}>
        <Kpi label="Health" value={w.healthScore} unit="/ 100" note={scoreLabel(w.healthScore)} />
        <Kpi label="Progress" value={`${w.stats.progress}%`} note={`${w.stats.done} of ${w.stats.total} tasks done`} />
        <Kpi label="Overdue" value={w.stats.overdue} tone={w.stats.overdue ? 'late' : undefined} note={`${w.stats.open} open · ${w.stats.blocked} blocked`} />
        <Kpi label="Time logged" value={formatDuration(w.stats.timeSpent)} note="All time, across projects" />
      </div>

      <WorkspaceTabs data={data} />
    </div>
  );
}
