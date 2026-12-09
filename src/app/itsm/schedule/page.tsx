import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { EngineerSchedule } from '@/components/itsm/Schedule';

export const metadata: Metadata = { title: 'Schedule · DreamShift EMS' };

export default async function Page() {
  await requireItsmPage();
  return <div className="page-wrapper"><EngineerSchedule /></div>;
}
