import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { BookTime } from '@/components/itsm/Schedule';

export const metadata: Metadata = { title: 'Talk to an engineer · DreamShift EMS' };

export default async function Page() {
  await requireItsmPage();
  return <div className="page-wrapper"><BookTime /></div>;
}
