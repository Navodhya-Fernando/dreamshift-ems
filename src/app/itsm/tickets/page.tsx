import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import TicketQueue from '@/components/itsm/TicketQueue';

export const metadata: Metadata = { title: 'All tickets · DreamShift EMS' };

export default async function TicketsPage() {
  await requireItsmPage();
  return <div className="page-wrapper"><TicketQueue /></div>;
}
