import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getMyWork } from '@/lib/work/mine';
import MyTasksView from '@/components/work/MyTasksView';

export const metadata: Metadata = { title: 'My tasks · DreamShift EMS' };

export default async function TasksPage() {
  const userId = await requireUserId();
  const work = await getMyWork(userId);
  return <div className="page-wrapper"><MyTasksView work={work} /></div>;
}
