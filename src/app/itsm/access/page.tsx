import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import Access from '@/components/itsm/Access';

export const metadata: Metadata = { title: 'Access · DreamShift EMS' };

export default async function Page() {
  await requireItsmPage();
  return <div className="page-wrapper"><Access /></div>;
}
