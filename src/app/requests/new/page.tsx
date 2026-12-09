import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import NewRequest from '@/components/itsm/NewRequest';

export const metadata: Metadata = { title: 'New request · DreamShift EMS' };

export default async function NewRequestPage({ searchParams }: { searchParams: Promise<{ type?: string; from?: string }> }) {
  await requireItsmPage();
  const { type, from } = await searchParams;
  return <div className="page-wrapper"><NewRequest initialType={type} fromChat={from === 'chat'} /></div>;
}
