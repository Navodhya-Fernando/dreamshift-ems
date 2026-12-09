import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import MyRequests from '@/components/itsm/MyRequests';

export const metadata: Metadata = { title: 'My requests · DreamShift EMS' };

export default async function RequestsPage() {
  await requireItsmPage();
  return <div className="page-wrapper"><MyRequests /></div>;
}
