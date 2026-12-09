import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import EngineeringOverview from '@/components/itsm/EngineeringOverview';

export const metadata: Metadata = { title: 'Engineering · DreamShift EMS' };

export default async function EngineeringPage() {
  await requireItsmPage();
  return <div className="page-wrapper"><EngineeringOverview /></div>;
}
