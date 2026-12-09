import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import TicketView from '@/components/itsm/TicketView';

export const metadata: Metadata = { title: 'Ticket · DreamShift EMS' };

export default async function EngineerTicketPage({ params }: { params: Promise<{ ref: string }> }) {
  await requireItsmPage();
  const { ref } = await params;
  return <div className="page-wrapper"><TicketView reference={decodeURIComponent(ref)} mode="engineer" /></div>;
}
