import type { Metadata } from 'next';
import { itsmInitial, requireItsmPage } from '@/lib/itsm/page';
import { HelpCentre, type ArticleSummary } from '@/components/itsm/kb';

export const metadata: Metadata = { title: 'Help · DreamShift EMS' };

export default async function HelpPage() {
  await requireItsmPage();
  const initial = await itsmInitial<{ articles: ArticleSummary[] }>('knowledge/articles');
  return <div className="page-wrapper"><HelpCentre initial={initial?.articles} /></div>;
}
