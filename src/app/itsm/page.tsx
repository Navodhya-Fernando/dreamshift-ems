import type { Metadata } from 'next';
import { itsmInitial, requireItsmPage } from '@/lib/itsm/page';
import EngineeringOverview from '@/components/itsm/EngineeringOverview';

export const metadata: Metadata = { title: 'Engineering · DreamShift EMS' };

export default async function EngineeringPage() {
  await requireItsmPage();
  const initial = await itsmInitial<Record<string, unknown>>('dashboard/overview');
  return <div className="page-wrapper"><EngineeringOverview initial={initial} /></div>;
}
