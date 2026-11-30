import type { Metadata } from 'next';
import { requireUserId } from '@/lib/work/session';
import { getTimesheet } from '@/lib/work/mine';
import TimesheetView from '@/components/time/TimesheetView';

export const metadata: Metadata = { title: 'Timesheet · DreamShift EMS' };
const DAY = 86_400_000;

export default async function TimePage({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const userId = await requireUserId();
  const { week } = await searchParams;
  const valid = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : undefined;
  // Load the week padded by a day on each side; the browser trims to its own time zone.
  const anchor = valid ? new Date(`${valid}T00:00:00Z`) : (() => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d; })();
  const data = await getTimesheet(userId, new Date(anchor.getTime() - DAY), new Date(anchor.getTime() + 8 * DAY));
  return <div className="page-wrapper"><TimesheetView data={data} week={valid} /></div>;
}
