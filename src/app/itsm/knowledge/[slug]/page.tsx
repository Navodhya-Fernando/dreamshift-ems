import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { KnowledgeEditor } from '@/components/itsm/KnowledgeAdmin';

export const metadata: Metadata = { title: 'Help article · DreamShift EMS' };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  await requireItsmPage();
  const { slug } = await params;
  return <div className="page-wrapper"><KnowledgeEditor slug={slug === 'new' ? null : slug} /></div>;
}
