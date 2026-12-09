import type { Metadata } from 'next';
import { itsmInitial, requireItsmPage } from '@/lib/itsm/page';
import type { Comment, Ticket } from '@/components/itsm/api';
import TicketView from '@/components/itsm/TicketView';

export const metadata: Metadata = { title: 'Ticket · DreamShift EMS' };

export default async function EngineerTicketPage({ params }: { params: Promise<{ ref: string }> }) {
  await requireItsmPage();
  const { ref } = await params;
  const enc = encodeURIComponent(decodeURIComponent(ref));
  const [ticket, comments] = await Promise.all([itsmInitial<Ticket>(`tickets/${enc}`), itsmInitial<{ items: Comment[] }>(`tickets/${enc}/comments`)]);
  return <div className="page-wrapper"><TicketView reference={decodeURIComponent(ref)} mode="engineer" initialTicket={ticket} initialComments={comments?.items} /></div>;
}
