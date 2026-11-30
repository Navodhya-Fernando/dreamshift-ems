import { normalizeProjectTaskStatuses, DEFAULT_PROJECT_TASK_STATUSES } from '@/lib/taskStatuses';
import { isDoneStatus, isOverdue, projectHealth, statsFor, workspaceHealth } from './metrics';
import type { Analytics, InboxItem, MyWork, Timesheet, Person, ProjectDetail, ProjectSummary, TaskItem, WorkspaceDetail, WorkspaceSummary } from './types';

/**
 * Sample data for reviewing the interface without a database (local development only).
 * Enabled only with EMS_DEMO_DATA=1, and always ignored on Vercel.
 */
export function isDemoMode() {
  return process.env.EMS_DEMO_DATA === '1' && !process.env.VERCEL && process.env.NODE_ENV !== 'test';
}

const day = (n: number) => { const d = new Date(); d.setUTCHours(12, 0, 0, 0); d.setUTCDate(d.getUTCDate() + n); return d.toISOString(); };
const id = (n: number) => n.toString(16).padStart(24, '0');

const PEOPLE: Person[] = [
  ['Rashmi Tharuka', 'Founder'], ['Nipuni', 'Data analyst'], ['Afrah', 'Client success'], ['Arafat', 'CV writer'],
  ['Methsara', 'Content lead'], ['Nirdusha', 'Outreach & SEO'], ['Haritha', 'Community coordinator'], ['Isuru', 'Community programme'],
].map(([name, title], i) => ({ id: id(0x100 + i), name, title, email: `${name.split(' ')[0].toLowerCase()}@dreamshift.example` }));
const P = (i: number) => PEOPLE[i].id;

const WS = [
  { id: id(0x200), name: 'Career Services', owner: 0, members: [0, 2, 3, 1] },
  { id: id(0x201), name: 'Marketing & Content', owner: 4, members: [4, 5, 0] },
  { id: id(0x202), name: 'Community Program', owner: 0, members: [6, 7, 0] },
  { id: id(0x203), name: 'Data Platform', owner: 1, members: [1, 0] },
];
const PROJECTS = [
  { id: id(0x300), ws: 0, name: 'December intake — CV programme', owner: 0, deadline: day(18), description: 'Templates, onboarding and ATS resources for the December client intake.' },
  { id: id(0x301), ws: 0, name: 'Client progress reports', owner: 2, deadline: day(3) },
  { id: id(0x302), ws: 0, name: 'Invest Victoria partnership', owner: 0, deadline: day(12) },
  { id: id(0x303), ws: 1, name: 'LinkedIn & Instagram content', owner: 4, deadline: day(31) },
  { id: id(0x304), ws: 1, name: 'Website & SEO', owner: 5, deadline: day(24) },
  { id: id(0x305), ws: 2, name: 'Career talk series', owner: 6, deadline: day(6) },
  { id: id(0x306), ws: 2, name: 'Bootcamp speakers', owner: 7, deadline: day(-1) },
  { id: id(0x307), ws: 3, name: 'Pulse analytics', owner: 1, deadline: day(15) },
];
type Raw = [project: number, title: string, status: string, priority: TaskItem['priority'], assignees: number[], due: number, start: number, logged: number, subs: [number, number]];
const RAW: Raw[] = [
  [0, 'Rewrite CV template pack', 'IN_PROGRESS', 'URGENT', [0], 0, -3, 3600, [3, 6]],
  [0, 'CV highlights — batch 4', 'IN_REVIEW', 'MEDIUM', [3], 1, -2, 14700, [8, 8]],
  [0, 'Onboarding pack for December intake', 'TODO', 'HIGH', [2], 3, 1, 0, [0, 3]],
  [0, 'ATS keyword guide — IT roles', 'TODO', 'MEDIUM', [3], 4, 2, 0, [0, 0]],
  [0, 'Mock interview slots for December', 'DONE', 'LOW', [2], -3, -6, 3000, [0, 0]],
  [0, 'Cover letter pairings', 'BLOCKED', 'HIGH', [0, 3], 2, -1, 1200, [1, 4]],
  [1, 'November progress reports — 12 clients', 'IN_PROGRESS', 'HIGH', [2, 0], 0, -4, 22200, [3, 5]],
  [1, 'Automate branded Word reports', 'BLOCKED', 'HIGH', [1], 2, -5, 10800, [2, 3]],
  [1, 'Client follow-up calls — week 49', 'TODO', 'MEDIUM', [2], -1, -2, 0, [0, 0]],
  [2, 'Invest Victoria follow-up deck', 'IN_PROGRESS', 'HIGH', [0], -3, -8, 7800, [2, 4]],
  [2, 'Prep call notes', 'TODO', 'LOW', [0], 1, 0, 0, [0, 0]],
  [3, 'Carousel: 5 visa myths', 'TODO', 'MEDIUM', [4], 0, -1, 0, [0, 0]],
  [3, 'Newsletter — December edition', 'IN_PROGRESS', 'MEDIUM', [4], 2, -2, 2700, [1, 3]],
  [4, 'Backlink outreach — 20 sites', 'IN_PROGRESS', 'MEDIUM', [5], 5, -4, 9000, [2, 3]],
  [4, 'Blog header images — batch 2', 'TODO', 'LOW', [4], -1, -4, 0, [0, 0]],
  [5, 'Career talk #14 — recruiter panel', 'IN_PROGRESS', 'HIGH', [6, 7], 6, -5, 3600, [1, 3]],
  [5, 'Reply to 3 recruiter invites', 'TODO', 'MEDIUM', [0], 0, 0, 0, [0, 0]],
  [6, 'Bootcamp speaker shortlist', 'TODO', 'HIGH', [7], 1, -6, 0, [0, 0]],
  [6, 'Speaker outreach — round 2', 'IN_PROGRESS', 'MEDIUM', [7, 6], 7, -1, 1800, [0, 0]],
  [7, 'Pulse dashboard QA — week 48', 'IN_REVIEW', 'HIGH', [1, 0], 0, -2, 2400, [2, 3]],
  [7, 'Stripe revenue tile', 'IN_PROGRESS', 'MEDIUM', [1], 4, -3, 6000, [0, 0]],
];
const TASKS: TaskItem[] = RAW.map(([p, title, status, priority, a, due, start, logged, [done, total]], i) => ({
  id: id(0x400 + i), projectId: PROJECTS[p].id, title, status, priority, assigneeIds: a.map(P), dueDate: day(due), startDate: day(start),
  createdAt: day(start - 1), updatedAt: day(-(i % 5)), timeSpent: logged, subtaskDone: done, subtaskTotal: total,
}));
const statuses = normalizeProjectTaskStatuses(DEFAULT_PROJECT_TASK_STATUSES);

function projectSummary(p: typeof PROJECTS[number]): ProjectSummary {
  const stats = statsFor(TASKS.filter(t => t.projectId === p.id));
  const base = { id: p.id, name: p.name, description: p.description, deadline: p.deadline, status: 'ACTIVE' as const, ownerId: P(p.owner), stats };
  return { ...base, health: projectHealth(base) };
}
function wsSummary(i: number): WorkspaceSummary {
  const w = WS[i];
  const projects = PROJECTS.filter(p => p.ws === i);
  const stats = statsFor(TASKS.filter(t => projects.some(p => p.id === t.projectId)));
  return { id: w.id, name: w.name, ownerId: P(w.owner), memberIds: w.members.map(P), projectCount: projects.length, stats, healthScore: workspaceHealth(stats, projects.map(p => projectSummary(p).health)) };
}

export const demoWorkspaces = () => ({ workspaces: WS.map((_, i) => wsSummary(i)), people: PEOPLE });

export function demoWorkspaceDetail(workspaceId: string): WorkspaceDetail | null {
  const i = WS.findIndex(w => w.id === workspaceId);
  if (i < 0) return null;
  const projects = PROJECTS.filter(p => p.ws === i);
  const tasks = TASKS.filter(t => projects.some(p => p.id === t.projectId));
  const open = tasks.filter(t => !isDoneStatus(t.status));
  return {
    workspace: wsSummary(i), projects: projects.map(projectSummary), people: PEOPLE, canManage: true,
    members: WS[i].members.map((m, k) => { const mine = open.filter(t => t.assigneeIds.includes(P(m))); return { userId: P(m), role: k === 0 ? 'OWNER' : k === 1 ? 'WORKSPACE_ADMIN' : 'EMPLOYEE', openTasks: mine.length, overdueTasks: mine.filter(t => isOverdue(t)).length }; }),
    upcoming: [...open].sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)).slice(0, 6),
    recent: [...tasks].sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!)).slice(0, 6),
  };
}

export function demoProjectDetail(projectId: string): ProjectDetail | null {
  const p = PROJECTS.find(x => x.id === projectId);
  if (!p) return null;
  return { project: { ...projectSummary(p), startDate: day(-14), taskStatuses: statuses }, workspace: { id: WS[p.ws].id, name: WS[p.ws].name }, tasks: TASKS.filter(t => t.projectId === p.id), people: PEOPLE };
}

/** "My work" as seen by the first sample person. */
export function demoMyWork(): MyWork {
  const me = PEOPLE[0];
  const withNames = (t: TaskItem) => { const p = PROJECTS.find(x => x.id === t.projectId)!; return { ...t, projectName: p.name, workspaceName: WS[p.ws].name }; };
  const mine = TASKS.filter(t => t.assigneeIds.includes(me.id) || t.assigneeIds.includes(P(2))).map(withNames);
  return {
    me, people: PEOPLE, loggedThisWeek: 41_400, loggedToday: 9_000,
    open: mine.filter(t => !isDoneStatus(t.status)), done: mine.filter(t => isDoneStatus(t.status)),
    projects: PROJECTS.map(p => ({ id: p.id, name: p.name, workspaceName: WS[p.ws].name, statuses, closed: false })),
  };
}

export function demoInbox(): InboxItem[] {
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  return [
    { id: id(0x500), type: 'mention', title: 'Afrah mentioned you', message: '@Rashmi can you check the November report for Dinil before it goes out?', link: `/projects/${PROJECTS[1].id}?task=${TASKS[6].id}`, isRead: false, createdAt: ago(0.4) },
    { id: id(0x501), type: 'assignment', title: 'New task assigned', message: 'You were assigned to "Reply to 3 recruiter invites".', link: `/tasks?task=${TASKS[16].id}`, isRead: false, createdAt: ago(2) },
    { id: id(0x502), type: 'deadline', title: 'Due today', message: '"Rewrite CV template pack" is due today.', link: `/tasks?task=${TASKS[0].id}`, isRead: false, createdAt: ago(5) },
    { id: id(0x503), type: 'deadline', title: 'Overdue', message: '"Invest Victoria follow-up deck" was due 3 days ago.', link: `/tasks?task=${TASKS[9].id}`, isRead: true, createdAt: ago(26) },
    { id: id(0x504), type: 'system', title: 'Weekly report ready', message: 'Career Services completed 12 tasks this week.', link: `/projects/workspace/${WS[0].id}`, isRead: true, createdAt: ago(50) },
  ];
}

export function demoTimesheet(from: Date, to: Date): Timesheet {
  const work = demoMyWork();
  const pick = [0, 6, 9, 1, 12, 19];
  const entries: Timesheet['entries'] = [];
  const monday = new Date(); monday.setHours(0, 0, 0, 0); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  for (let d = 0; d < 7; d++) {
    const base = new Date(monday); base.setDate(base.getDate() + d);
    if (base > new Date()) break;
    if (base.getDay() === 0) continue;
    [[9, 0, 95], [11, 0, 70], [14, 15, 110], [16, 30, 45]].slice(0, base.getDay() === 6 ? 1 : 4).forEach(([h, m, mins], k) => {
      const t = TASKS[pick[(d + k) % pick.length]]; const p = PROJECTS.find(x => x.id === t.projectId)!;
      const start = new Date(base); start.setHours(h, m, 0, 0);
      const end = new Date(start.getTime() + mins * 60_000);
      if (end > new Date()) return;
      entries.push({ id: id(0x600 + d * 10 + k), taskId: t.id, taskTitle: t.title, projectId: p.id, projectName: p.name, workspaceName: WS[p.ws].name, start: start.toISOString(), end: end.toISOString(), seconds: mins * 60, note: k === 1 ? 'Client calls and notes' : '', source: k === 3 ? 'MANUAL' : 'TIMER' });
    });
  }
  return { from: from.toISOString(), to: to.toISOString(), entries: entries.reverse(), tasks: work.open, recentTaskIds: [...new Set(entries.map(e => e.taskId))].slice(0, 5) };
}

export function demoAnalytics(days: number, withTeam: boolean): Analytics {
  const d = (i: number) => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - (days - 1 - i)); return x.toISOString().slice(0, 10); };
  const myDaily = Array.from({ length: days }, (_, i) => { const wd = new Date(d(i)).getDay(); return { day: d(i), seconds: wd === 0 ? 0 : wd === 6 ? 3600 : 3600 * (4 + ((i * 7) % 5)) }; });
  const seconds = myDaily.reduce((n, x) => n + x.seconds, 0);
  const ps = PROJECTS.slice(0, 6).map((p, i) => ({ name: p.name, workspace: WS[p.ws].name, seconds: Math.round(seconds * [0.34, 0.22, 0.17, 0.12, 0.09, 0.06][i]) }));
  const weeks = Array.from({ length: 8 }, (_, i) => { const x = new Date(); x.setDate(x.getDate() - 7 * (7 - i)); return { week: x.toISOString().slice(0, 10), done: [6, 8, 5, 9, 11, 7, 10, 4][i], onTime: [5, 7, 5, 7, 10, 6, 9, 4][i] }; });
  return {
    rangeDays: days, myDaily, myByProject: ps, myDonePerWeek: weeks,
    mine: { seconds, done: 23, onTimeRate: 87, open: 9, overdue: 2 },
    team: withTeam ? {
      seconds: seconds * 5.2,
      people: PEOPLE.map((p, i) => ({ id: p.id, name: p.name, email: p.email, title: p.title, seconds: Math.round(seconds * [1, 1.1, 0.9, 1.2, 0.7, 0.6, 0.4, 0.3][i]), done: [23, 19, 21, 31, 12, 9, 6, 4][i], open: [9, 4, 6, 3, 5, 3, 2, 3][i], overdue: [2, 0, 1, 0, 1, 0, 0, 1][i], topProject: PROJECTS[[0, 7, 1, 0, 3, 4, 5, 6][i]].name })),
      byProject: PROJECTS.map((p, i) => ({ name: p.name, workspace: WS[p.ws].name, seconds: Math.round(seconds * [1.4, 1.1, 0.5, 0.8, 0.7, 0.4, 0.3, 1][i]), people: [3, 2, 1, 2, 2, 2, 2, 2][i] })).sort((a, b) => b.seconds - a.seconds),
    } : undefined,
  };
}
