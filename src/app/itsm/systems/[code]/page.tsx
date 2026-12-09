import type { Metadata } from 'next';
import { requireItsmPage } from '@/lib/itsm/page';
import { SystemDetail } from '@/components/itsm/Systems';

export const metadata: Metadata = { title: 'System · DreamShift EMS' };

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  await requireItsmPage();
  const { code } = await params;
  return <div className="page-wrapper"><SystemDetail code={encodeURIComponent(code)} /></div>;
}
