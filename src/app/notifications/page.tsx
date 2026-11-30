import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getInbox } from '@/lib/work/mine';
import InboxView from '@/components/work/InboxView';

export const metadata: Metadata = { title: 'Inbox · DreamShift EMS' };

export default async function InboxPage() {
  const userId = await requireUserId();
  const items = await getInbox(userId, 50);
  return <div className="page-wrapper"><InboxView initial={items} /></div>;
}
