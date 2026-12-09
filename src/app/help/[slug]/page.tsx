import type { Metadata } from 'next';
import { itsmInitial, requireItsmPage } from '@/lib/itsm/page';
import { HelpArticle, type Article } from '@/components/itsm/kb';

export const metadata: Metadata = { title: 'Help article · DreamShift EMS' };

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  await requireItsmPage();
  const { slug } = await params;
  const initial = await itsmInitial<Article>(`knowledge/articles/${encodeURIComponent(slug)}`);
  return <div className="page-wrapper"><HelpArticle slug={slug} initial={initial} /></div>;
}
