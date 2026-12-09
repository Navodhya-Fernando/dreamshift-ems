import type { Metadata } from 'next';
import { itsmInitial, requireItsmPage } from '@/lib/itsm/page';
import type { Ticket } from '@/components/itsm/api';
import MyRequests from '@/components/itsm/MyRequests';

export const metadata: Metadata = { title: 'My requests · DreamShift EMS' };

export default async function RequestsPage() {
  await requireItsmPage();
  const initial = await itsmInitial<{ items: Ticket[] }>('tickets?scope=mine&limit=200');
  return <div className="page-wrapper"><MyRequests initial={initial?.items} /></div>;
}
