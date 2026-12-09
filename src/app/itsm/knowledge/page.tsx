import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { KnowledgeList } from '@/components/itsm/KnowledgeAdmin';

export const metadata: Metadata = { title: 'Help articles · DreamShift EMS' };

export default async function Page() {
  await requireItsmPage();
  return <div className="page-wrapper"><KnowledgeList /></div>;
}
