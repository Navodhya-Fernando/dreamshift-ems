import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getProjectDirectory } from '@/lib/work/data';
import ProjectsDirectory from '@/components/work/ProjectsDirectory';

export const metadata: Metadata = { title: 'Projects · DreamShift EMS' };

export default async function ProjectsPage() {
  const userId = await requireUserId();
  const { workspaces, people } = await getProjectDirectory(userId);
  return <div className="page-wrapper"><ProjectsDirectory groups={workspaces} people={people} /></div>;
}
