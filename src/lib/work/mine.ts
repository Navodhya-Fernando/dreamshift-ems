import 'server-only';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongoose';
import Project from '@/models/Project';
import Workspace from '@/models/Workspace';
import Task from '@/models/Task';
import TimeEntry from '@/models/TimeEntry';
import Notification from '@/models/Notification';
import { DEFAULT_PROJECT_TASK_STATUSES, normalizeProjectTaskStatuses } from '@/lib/taskStatuses';
import { isDoneStatus } from './metrics';
import { anyIdForm, iso, loadPeople, oid, TASK_FIELDS, toTask } from './data';
import { demoAnalytics, demoInbox, demoMyWork, demoTimesheet, isDemoMode } from './demo';
import type { Analytics, InboxItem, MyProject, MyTask, MyWork, PersonStats, ProfileData, Timesheet } from './types';
import User from '@/models/User';
import WorkspaceMember from '@/models/WorkspaceMember';

type Doc = Record<string, unknown> & { _id: mongoose.Types.ObjectId };
const DONE_WINDOW_DAYS = 14;
const DONE_FORMS = ['DONE', 'COMPLETED', 'Completed', 'Done', 'done', 'completed'];

/** Tasks assigned to a user, matched on the indexed canonical fields (ids stored as ObjectId or, for old rows, string). */
export const assignedTo = (userId: string) => ({ $or: [{ assigneeIds: anyIdForm([userId]) }, { assigneeId: anyIdForm([userId]) }] });

function startOfWeek(now: Date) { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; }

/** Everything Home and My tasks need, in four parallel queries: no descriptions, comments or attachments. */
export async function getMyWork(userId: string): Promise<MyWork> {
  if (isDemoMode()) return demoMyWork();
  await dbConnect();
  const now = new Date();
  const doneSince = new Date(now.getTime() - DONE_WINDOW_DAYS * 86_400_000);
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const uid = oid(userId);

  const [openRaw, doneRaw, projectsRaw, time] = await Promise.all([
    Task.collection.find({ ...assignedTo(userId), status: { $nin: DONE_FORMS } }, { projection: TASK_FIELDS }).sort({ dueDate: 1 }).limit(1000).toArray() as Promise<Doc[]>,
    Task.collection.find({ $and: [assignedTo(userId), { status: { $in: DONE_FORMS } }, { $or: [{ endDate: { $gte: doneSince } }, { updatedAt: { $gte: doneSince } }] }] }, { projection: TASK_FIELDS }).sort({ updatedAt: -1 }).limit(200).toArray() as Promise<Doc[]>,
    Project.collection.find({}, { projection: { name: 1, workspaceId: 1, workspace_id: 1, taskStatuses: 1, status: 1 } }).sort({ name: 1 }).toArray() as Promise<Doc[]>,
    uid ? TimeEntry.collection.aggregate<{ _id: null; week: number; today: number }>([
      { $match: { userId: uid, startTime: { $gte: startOfWeek(now) } } },
      { $group: { _id: null, week: { $sum: '$durationSeconds' }, today: { $sum: { $cond: [{ $gte: ['$startTime', today] }, '$durationSeconds', 0] } } } },
    ]).toArray() : Promise.resolve([]),
  ]);

  const wsIds = [...new Set(projectsRaw.map(p => String(p.workspaceId || p.workspace_id || '')).filter(Boolean))];
  const [workspaces, people] = await Promise.all([
    Workspace.collection.find({ _id: { $in: wsIds.map(oid).filter(Boolean) as mongoose.Types.ObjectId[] } }, { projection: { name: 1 } }).toArray(),
    loadPeople(),
  ]);
  const wsName = new Map(workspaces.map(w => [String(w._id), String(w.name || 'Workspace')]));
  const projects: MyProject[] = projectsRaw.map(p => ({
    id: String(p._id), name: String(p.name || 'Untitled project'), workspaceName: wsName.get(String(p.workspaceId || p.workspace_id || '')) || 'Workspace',
    statuses: normalizeProjectTaskStatuses(p.taskStatuses || DEFAULT_PROJECT_TASK_STATUSES), closed: String(p.status || '').toUpperCase() === 'CLOSED',
  }));
  const byId = new Map(projects.map(p => [p.id, p]));
  const shape = (t: Doc): MyTask => {
    const pid = String(t.projectId || t.project_id || '');
    const p = byId.get(pid);
    return { ...toTask(t, p?.statuses || DEFAULT_PROJECT_TASK_STATUSES), projectName: p?.name || 'No project', workspaceName: p?.workspaceName || '' };
  };
  const open = openRaw.map(shape).filter(t => !isDoneStatus(t.status));
  return {
    me: people.find(p => p.id === userId) || null,
    open,
    done: doneRaw.map(shape),
    projects,
    people,
    loggedThisWeek: time[0]?.week || 0,
    loggedToday: time[0]?.today || 0,
  };
}

/** Latest notifications for the inbox and the home page. */
export async function getInbox(userId: string, limit = 50, before?: string): Promise<InboxItem[]> {
  if (isDemoMode()) return demoInbox();
  const uid = oid(userId);
  if (!uid) return [];
  await dbConnect();
  const rows = await Notification.collection.find(
    { userId: uid, ...(before && !Number.isNaN(Date.parse(before)) ? { createdAt: { $lt: new Date(before) } } : {}) },
    { projection: { type: 1, title: 1, message: 1, link: 1, isRead: 1, createdAt: 1 } },
  ).sort({ createdAt: -1 }).limit(limit).toArray();
  return rows.map(n => ({
    id: String(n._id), type: (['assignment', 'mention', 'deadline'].includes(String(n.type)) ? n.type : 'system') as InboxItem['type'],
    title: String(n.title || ''), message: String(n.message || ''), link: n.link ? String(n.link) : undefined, isRead: Boolean(n.isRead), createdAt: iso(n.createdAt) || new Date().toISOString(),
  }));
}

/**
 * Time entries between two instants plus the tasks you can track against.
 * The page asks for the local week padded by a day on each side; the browser trims to its own time zone.
 */
export async function getTimesheet(userId: string, from: Date, to: Date): Promise<Timesheet> {
  if (isDemoMode()) return demoTimesheet(from, to);
  const uid = oid(userId);
  if (!uid) return { from: from.toISOString(), to: to.toISOString(), entries: [], tasks: [], recentTaskIds: [] };
  await dbConnect();
  const [work, raw, recent] = await Promise.all([
    getMyWork(userId),
    TimeEntry.collection.find({ userId: uid, startTime: { $gte: from, $lt: to } }, { projection: { taskId: 1, projectId: 1, startTime: 1, endTime: 1, durationSeconds: 1, note: 1, source: 1 } }).sort({ startTime: -1 }).limit(1000).toArray(),
    TimeEntry.collection.aggregate<{ _id: mongoose.Types.ObjectId }>([{ $match: { userId: uid } }, { $sort: { startTime: -1 } }, { $limit: 60 }, { $group: { _id: '$taskId', at: { $max: '$startTime' } } }, { $sort: { at: -1 } }, { $limit: 6 }]).toArray(),
  ]);
  const taskIds = [...new Set(raw.map(e => String(e.taskId)))];
  const titles = taskIds.length ? await Task.collection.find({ _id: { $in: taskIds.map(oid).filter(Boolean) as mongoose.Types.ObjectId[] } }, { projection: { title: 1 } }).toArray() : [];
  const titleOf = new Map(titles.map(t => [String(t._id), String(t.title || 'Task')]));
  const projectOf = new Map(work.projects.map(p => [p.id, p]));
  return {
    from: from.toISOString(), to: to.toISOString(), tasks: work.open,
    recentTaskIds: recent.map(r => String(r._id)),
    entries: raw.map(e => {
      const p = projectOf.get(String(e.projectId));
      return {
        id: String(e._id), taskId: String(e.taskId), taskTitle: titleOf.get(String(e.taskId)) || 'Deleted task', projectId: String(e.projectId), projectName: p?.name || 'Project', workspaceName: p?.workspaceName || '',
        start: iso(e.startTime) || '', end: iso(e.endTime) || '', seconds: Number(e.durationSeconds || 0), note: String(e.note || ''), source: String(e.source).toUpperCase() === 'MANUAL' ? 'MANUAL' as const : 'TIMER' as const,
      };
    }),
  };
}

const ymdUTC = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Hours and delivery for the last `days` days. Everyone sees their own numbers; managers also get the team view
 * (hours per person and per project from time entries, tasks completed, open and overdue per person).
 * All figures come from aggregations, so no task or entry documents are sent to the browser.
 */
export async function getAnalytics(userId: string, days: number, withTeam: boolean): Promise<Analytics> {
  if (isDemoMode()) return demoAnalytics(days, withTeam);
  const uid = oid(userId);
  await dbConnect();
  const now = new Date();
  const since = new Date(now); since.setUTCHours(0, 0, 0, 0); since.setUTCDate(since.getUTCDate() - (days - 1));
  const eightWeeks = new Date(now.getTime() - 56 * 86_400_000);
  const doneMatch = { status: { $in: DONE_FORMS } };

  const [work, myDaily, myProj, myWeeks, team, teamDone, teamOpen] = await Promise.all([
    getMyWork(userId),
    TimeEntry.collection.aggregate<{ _id: string; s: number }>([{ $match: { userId: uid, startTime: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$startTime' } }, s: { $sum: '$durationSeconds' } } }]).toArray(),
    TimeEntry.collection.aggregate<{ _id: mongoose.Types.ObjectId; s: number }>([{ $match: { userId: uid, startTime: { $gte: since } } }, { $group: { _id: '$projectId', s: { $sum: '$durationSeconds' } } }, { $sort: { s: -1 } }, { $limit: 8 }]).toArray(),
    Task.collection.aggregate<{ _id: string; done: number; onTime: number }>([
      { $match: { $and: [assignedTo(userId), doneMatch, { endDate: { $gte: eightWeeks } }] } },
      { $group: { _id: { $dateToString: { format: '%G-W%V', date: '$endDate' } }, done: { $sum: 1 }, onTime: { $sum: { $cond: [{ $or: [{ $not: ['$dueDate'] }, { $lte: ['$endDate', { $add: ['$dueDate', 86_400_000] }] }] }, 1, 0] } } } },
    ]).toArray(),
    withTeam ? TimeEntry.collection.aggregate<{ _id: { u: mongoose.Types.ObjectId; p: mongoose.Types.ObjectId }; s: number }>([{ $match: { startTime: { $gte: since } } }, { $group: { _id: { u: '$userId', p: '$projectId' }, s: { $sum: '$durationSeconds' } } }]).toArray() : Promise.resolve([]),
    withTeam ? Task.collection.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([{ $match: { ...doneMatch, endDate: { $gte: since } } }, { $unwind: '$assigneeIds' }, { $group: { _id: '$assigneeIds', n: { $sum: 1 } } }]).toArray() : Promise.resolve([]),
    withTeam ? Task.collection.aggregate<{ _id: mongoose.Types.ObjectId; open: number; overdue: number }>([{ $match: { status: { $nin: DONE_FORMS } } }, { $unwind: '$assigneeIds' }, { $group: { _id: '$assigneeIds', open: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: [{ $type: '$dueDate' }, 'missing'] }, { $lt: ['$dueDate', now] }] }, 1, 0] } } } }]).toArray() : Promise.resolve([]),
  ]);

  const projectOf = new Map(work.projects.map(p => [p.id, p]));
  const dailyMap = new Map(myDaily.map(d => [d._id, d.s]));
  const daily = Array.from({ length: days }, (_, i) => { const d = new Date(since); d.setUTCDate(d.getUTCDate() + i); const k = ymdUTC(d); return { day: k, seconds: dailyMap.get(k) || 0 }; });
  const weeks = [...myWeeks].sort((a, b) => a._id.localeCompare(b._id)).map(w => ({ week: w._id, done: w.done, onTime: w.onTime }));
  const doneRange = work.done.filter(t => t.endDate && Date.parse(t.endDate) >= since.getTime());
  const onTime = doneRange.filter(t => !t.dueDate || Date.parse(t.endDate!) <= Date.parse(t.dueDate) + 86_400_000).length;

  const result: Analytics = {
    rangeDays: days,
    myDaily: daily,
    myByProject: myProj.map(p => ({ name: projectOf.get(String(p._id))?.name || 'Project', workspace: projectOf.get(String(p._id))?.workspaceName || '', seconds: p.s })),
    myDonePerWeek: weeks,
    mine: { seconds: daily.reduce((n, d) => n + d.seconds, 0), done: doneRange.length, onTimeRate: doneRange.length ? Math.round((onTime / doneRange.length) * 100) : null, open: work.open.length, overdue: work.open.filter(t => t.dueDate && Date.parse(t.dueDate) < now.getTime()).length },
  };

  if (withTeam) {
    const people = new Map<string, PersonStats>(work.people.map(p => [p.id, { id: p.id, name: p.name, email: p.email, title: p.title, seconds: 0, done: 0, open: 0, overdue: 0 }]));
    const topBy = new Map<string, Map<string, number>>();
    const byProject = new Map<string, { s: number; users: Set<string> }>();
    for (const r of team) {
      const u = String(r._id.u), p = String(r._id.p);
      const ps = people.get(u); if (ps) ps.seconds += r.s;
      const m = topBy.get(u) || new Map(); m.set(p, (m.get(p) || 0) + r.s); topBy.set(u, m);
      const bp = byProject.get(p) || { s: 0, users: new Set<string>() }; bp.s += r.s; bp.users.add(u); byProject.set(p, bp);
    }
    for (const r of teamDone) { const ps = people.get(String(r._id)); if (ps) ps.done = r.n; }
    for (const r of teamOpen) { const ps = people.get(String(r._id)); if (ps) { ps.open = r.open; ps.overdue = r.overdue; } }
    for (const [u, m] of topBy) { const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; const ps = people.get(u); if (ps && top) ps.topProject = projectOf.get(top[0])?.name; }
    const list = [...people.values()].filter(p => p.seconds || p.done || p.open).sort((a, b) => b.seconds - a.seconds || b.done - a.done);
    result.team = {
      people: list,
      seconds: list.reduce((n, p) => n + p.seconds, 0),
      byProject: [...byProject.entries()].map(([id, v]) => ({ name: projectOf.get(id)?.name || 'Project', workspace: projectOf.get(id)?.workspaceName || '', seconds: v.s, people: v.users.size })).sort((a, b) => b.seconds - a.seconds).slice(0, 12),
    };
  }
  return result;
}

/** Your profile: identity, role history, workspaces and a summary of current work. */
export async function getProfile(userId: string): Promise<ProfileData | null> {
  const work = await getMyWork(userId);
  const summary = { open: work.open.length, overdue: work.open.filter(t => t.dueDate && Date.parse(t.dueDate) < Date.now() && !t.status.startsWith('DONE')).length, doneRecent: work.done.length, loggedWeek: work.loggedThisWeek };
  if (isDemoMode()) {
    const me = work.me!;
    return { me: { ...me, role: 'OWNER', joined: '2024-03-01T00:00:00.000Z', linkedin: 'https://www.linkedin.com/' }, work: summary,
      history: [{ title: 'Founder', from: '2024-03-01T00:00:00.000Z' }],
      workspaces: [['Career Services', 'OWNER'], ['Marketing & Content', 'EMPLOYEE'], ['Community Program', 'OWNER'], ['Data Platform', 'WORKSPACE_ADMIN']].map(([name, role], i) => ({ id: String(0x200 + i), name, role })) };
  }
  const uid = oid(userId);
  if (!uid) return null;
  await dbConnect();
  const [u, rows] = await Promise.all([
    User.collection.findOne({ _id: uid }, { projection: { name: 1, email: 1, image: 1, linkedinProfilePicUrl: 1, linkedinProfileUrl: 1, designation: 1, role: 1, dateJoined: 1, createdAt: 1, employmentHistory: 1, contractExpiry: 1 } }),
    WorkspaceMember.collection.find({ userId: anyIdForm([userId]) }, { projection: { workspaceId: 1, role: 1 } }).toArray(),
  ]);
  if (!u) return null;
  const ws = rows.length ? await Workspace.collection.find({ _id: { $in: rows.map(r => oid(r.workspaceId)).filter(Boolean) as mongoose.Types.ObjectId[] } }, { projection: { name: 1 } }).toArray() : [];
  const wsName = new Map(ws.map(w => [String(w._id), String(w.name || 'Workspace')]));
  type H = { title?: string; startedAt?: string | Date; endedAt?: string | Date; note?: string };
  const raw = (Array.isArray(u.employmentHistory) ? u.employmentHistory : []) as H[];
  const history = raw.filter(h => h.title && h.startedAt).map(h => ({ title: String(h.title), from: iso(h.startedAt) || '', to: iso(h.endedAt), note: h.note ? String(h.note) : undefined })).sort((a, b) => b.from.localeCompare(a.from));
  const joined = iso(u.dateJoined || u.createdAt);
  return {
    me: { id: userId, name: String(u.name || u.email), email: String(u.email || ''), image: (u.linkedinProfilePicUrl || u.image || undefined) as string | undefined, title: u.designation ? String(u.designation) : undefined, role: String(u.role || 'EMPLOYEE'), joined, linkedin: u.linkedinProfileUrl ? String(u.linkedinProfileUrl) : undefined, contractEnds: iso(u.contractExpiry) },
    history: history.length ? history : [{ title: String(u.designation || 'Team member'), from: joined || '' }],
    workspaces: rows.map(r => ({ id: String(r.workspaceId), name: wsName.get(String(r.workspaceId)) || 'Workspace', role: String(r.role || 'EMPLOYEE') })).sort((a, b) => a.name.localeCompare(b.name)),
    work: summary,
  };
}
