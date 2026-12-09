import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { SystemsList } from '@/components/itsm/Systems';

export const metadata: Metadata = { title: 'Systems · DreamShift EMS' };

export default async function Page() {
  await requireItsmPage();
  return <div className="page-wrapper"><SystemsList /></div>;
}
