import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import Icon from '@/components/ui/Icon';
import { requireUserId } from '@/lib/work/session';
import { getTaskDetail } from '@/lib/work/data';
import TaskPageView from '@/components/work/TaskPageView';

export const metadata: Metadata = { title: 'Task · DreamShift EMS' };

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await requireUserId();
  const data = await getTaskDetail(userId, id);
  if (!data) notFound();
  return (
    <div className="page-wrapper" style={{ maxWidth: 860 }}>
      <nav className="w-crumbs" aria-label="Breadcrumb">
        <Link href={`/projects/workspace/${data.workspace.id}`}>{data.workspace.name}</Link><Icon name="right" size={14} />
        <Link href={`/projects/${data.project.id}`}>{data.project.name}</Link><Icon name="right" size={14} />
        <Link href={`/projects/${data.project.id}?view=list`}>Tasks</Link>
      </nav>
      <TaskPageView initial={data.task} project={data.project} people={data.people} />
    </div>
  );
}
