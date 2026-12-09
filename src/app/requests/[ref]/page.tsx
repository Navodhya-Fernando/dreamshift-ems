import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import TicketView from '@/components/itsm/TicketView';

export const metadata: Metadata = { title: 'Request · DreamShift EMS' };

export default async function RequestPage({ params }: { params: Promise<{ ref: string }> }) {
  await requireItsmPage();
  const { ref } = await params;
  return <div className="page-wrapper"><TicketView reference={decodeURIComponent(ref)} mode="employee" /></div>;
}
