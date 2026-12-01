import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getMyWork } from '@/lib/work/mine';
import RecurringManager from '@/components/tasks/RecurringManager';

export const metadata: Metadata = { title: 'Recurring tasks · DreamShift EMS' };

export default async function RecurringPage() {
  const userId = await requireUserId();
  const { projects, people, me } = await getMyWork(userId);
  return <div className="page-wrapper"><RecurringManager projects={projects} people={people} meId={me?.id} /></div>;
}
