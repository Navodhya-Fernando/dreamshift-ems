import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getMyWork } from '@/lib/work/mine';
import BulkImport from '@/components/tasks/BulkImport';

export const metadata: Metadata = { title: 'Import tasks · DreamShift EMS' };

export default async function BulkPage() {
  const userId = await requireUserId();
  const { projects } = await getMyWork(userId);
  return <div className="page-wrapper"><BulkImport projects={projects} /></div>;
}
