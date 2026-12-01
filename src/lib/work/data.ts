import 'server-only';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongoose';
import Workspace from '@/models/Workspace';
import Project from '@/models/Project';
import Task from '@/models/Task';
import User from '@/models/User';
import WorkspaceMember from '@/models/WorkspaceMember';
import { getAccessibleWorkspaceIds, hasWorkspaceAccess } from '@/lib/tenancy';
import { hasWorkspacePermission } from '@/lib/roles.server';
import { DEFAULT_PROJECT_TASK_STATUSES, normalizeProjectTaskStatuses, normalizeTaskStatusForProject } from '@/lib/taskStatuses';
import { isDoneStatus, isOverdue, normalizePriority, projectHealth, statsFor, workspaceHealth } from './metrics';
import type { Person, ProjectDetail, ProjectSummary, StatusOption, TaskItem, WorkspaceDetail, WorkspaceMemberItem, WorkspaceSummary } from './types';
import { demoProjectDetail, demoWorkspaceDetail, demoWorkspaces, isDemoMode } from './demo';

type Doc = Record<string, unknown> & { _id: mongoose.Types.ObjectId };
export const oid = (v: unknown) => (mongoose.isValidObjectId(String(v)) ? new mongoose.Types.ObjectId(String(v)) : null);
export const iso = (v: unknown) => { if (!v) return undefined; const d = new Date(v as string); return Number.isNaN(d.getTime()) ? undefined : d.toISOString(); };
/** Matches an id stored either as an ObjectId (canonical) or as a string (records written before the cleanup), using one indexed field. */
export const anyIdForm = (ids: Array<string | mongoose.Types.ObjectId>) => ({ $in: ids.flatMap(id => [new mongoose.Types.ObjectId(String(id)), String(id)]) });

export const TASK_FIELDS = { title: 1, status: 1, priority: 1, assigneeId: 1, assigneeIds: 1, dueDate: 1, due_date: 1, startDate: 1, start_date: 1, endDate: 1, createdAt: 1, created_at: 1, updatedAt: 1, timeSpent: 1, subtasks: 1, projectId: 1, project_id: 1 } as const;

export function toTask(t: Doc, statuses: StatusOption[]): TaskItem {
  const ids = new Set<string>();
  for (const v of Array.isArray(t.assigneeIds) ? t.assigneeIds : []) if (v) ids.add(String(v));
  if (t.assigneeId) ids.add(String(t.assigneeId));
  const subtasks = Array.isArray(t.subtasks) ? (t.subtasks as Array<{ isCompleted?: boolean; completed?: boolean }>) : [];
  return {
    id: String(t._id),
    title: String(t.title || 'Untitled task'),
    status: normalizeTaskStatusForProject(String(t.status || 'TODO').replace(/\s+/g, '_'), statuses),
    priority: normalizePriority(t.priority),
    assigneeIds: [...ids].filter(id => mongoose.isValidObjectId(id)),
    dueDate: iso(t.dueDate || t.due_date),
    startDate: iso(t.startDate || t.start_date),
    endDate: iso(t.endDate),
    createdAt: iso(t.createdAt || t.created_at),
    updatedAt: iso(t.updatedAt),
    timeSpent: Number(t.timeSpent || 0),
    subtaskTotal: subtasks.length,
    subtaskDone: subtasks.filter(s => s?.isCompleted || s?.completed).length,
    projectId: String(t.projectId || t.project_id || ''),
  };
}

export async function loadPeople(ids?: string[]): Promise<Person[]> {
  const filter = ids ? { _id: { $in: ids.map(oid).filter(Boolean) } } : { employmentStatus: { $ne: 'LEFT' } };
  const users = await User.find(filter, { name: 1, email: 1, image: 1, linkedinProfilePicUrl: 1, designation: 1 }).sort({ name: 1 }).lean();
  return users.map(u => ({ id: String(u._id), name: u.name || u.email, email: u.email, image: u.linkedinProfilePicUrl || u.image || undefined, title: u.designation || undefined }));
}

function summarizeProject(p: Doc, tasks: TaskItem[]): ProjectSummary {
  const stats = statsFor(tasks);
  const base = { id: String(p._id), name: String(p.name || 'Untitled project'), description: p.description ? String(p.description) : undefined, deadline: iso(p.deadline || p.end_date), status: String(p.status || 'ACTIVE').toUpperCase() === 'CLOSED' ? 'CLOSED' as const : 'ACTIVE' as const, ownerId: p.ownerId ? String(p.ownerId) : undefined, stats };
  return { ...base, health: projectHealth(base) };
}

/** Every task of the given projects, in one indexed query. */
async function tasksForProjects(projects: Doc[]) {
  if (!projects.length) return new Map<string, TaskItem[]>();
  const statusesById = new Map(projects.map(p => [String(p._id), normalizeProjectTaskStatuses(p.taskStatuses || DEFAULT_PROJECT_TASK_STATUSES)]));
  const raw = await Task.collection.find({ projectId: anyIdForm(projects.map(p => p._id)) }, { projection: TASK_FIELDS }).toArray() as Doc[];
  const byProject = new Map<string, TaskItem[]>(projects.map(p => [String(p._id), []]));
  for (const t of raw) {
    const pid = String(t.projectId || t.project_id || '');
    byProject.get(pid)?.push(toTask(t, statusesById.get(pid) || DEFAULT_PROJECT_TASK_STATUSES));
  }
  return byProject;
}

async function membershipsFor(workspaceIds: string[]) {
  const rows = await WorkspaceMember.collection.find({ workspaceId: anyIdForm(workspaceIds) }, { projection: { workspaceId: 1, userId: 1, role: 1 } }).toArray();
  const byWorkspace = new Map<string, Array<{ userId: string; role: string }>>();
  for (const r of rows) {
    const list = byWorkspace.get(String(r.workspaceId)) || [];
    list.push({ userId: String(r.userId), role: String(r.role || 'EMPLOYEE') });
    byWorkspace.set(String(r.workspaceId), list);
  }
  return byWorkspace;
}

function summarizeWorkspace(w: Doc, projects: ProjectSummary[], tasks: TaskItem[], members: Array<{ userId: string }>): WorkspaceSummary {
  const stats = statsFor(tasks);
  const memberIds = [...new Set([...(w.ownerId ? [String(w.ownerId)] : []), ...members.map(m => m.userId)])];
  return { id: String(w._id), name: String(w.name || 'Workspace'), ownerId: w.ownerId ? String(w.ownerId) : undefined, memberIds, projectCount: projects.length, stats, healthScore: workspaceHealth(stats, projects.filter(p => p.status === 'ACTIVE').map(p => p.health)) };
}

export async function getWorkspaceDirectory(userId: string): Promise<{ workspaces: WorkspaceSummary[]; people: Person[] }> {
  if (isDemoMode()) return demoWorkspaces();
  await dbConnect();
  const ids = await getAccessibleWorkspaceIds(userId);
  const [workspaces, projects, members] = await Promise.all([
    Workspace.collection.find({ _id: { $in: ids.map(oid).filter(Boolean) as mongoose.Types.ObjectId[] } }).sort({ name: 1 }).toArray() as Promise<Doc[]>,
    Project.collection.find({ workspaceId: anyIdForm(ids) }, { projection: { name: 1, workspaceId: 1, deadline: 1, end_date: 1, status: 1, taskStatuses: 1, ownerId: 1 } }).toArray() as Promise<Doc[]>,
    membershipsFor(ids),
  ]);
  const tasksByProject = await tasksForProjects(projects);
  const result = workspaces.map(w => {
    const own = projects.filter(p => String(p.workspaceId) === String(w._id));
    const summaries = own.map(p => summarizeProject(p, tasksByProject.get(String(p._id)) || []));
    return summarizeWorkspace(w, summaries, own.flatMap(p => tasksByProject.get(String(p._id)) || []), members.get(String(w._id)) || []);
  });
  const people = await loadPeople([...new Set(result.flatMap(w => w.memberIds))]);
  return { workspaces: result, people };
}

export async function getWorkspaceDetail(userId: string, workspaceId: string): Promise<WorkspaceDetail | null> {
  if (isDemoMode()) return demoWorkspaceDetail(workspaceId);
  const wid = oid(workspaceId);
  if (!wid) return null;
  await dbConnect();
  if (!(await hasWorkspaceAccess(userId, workspaceId))) return null;
  const [w, projects, membersByWs, canManage] = await Promise.all([
    Workspace.collection.findOne({ _id: wid }) as Promise<Doc | null>,
    Project.collection.find({ workspaceId: anyIdForm([wid]) }).sort({ updatedAt: -1 }).toArray() as Promise<Doc[]>,
    membershipsFor([workspaceId]),
    hasWorkspacePermission(userId, workspaceId, 'workspace.members.manage'),
  ]);
  if (!w) return null;
  const tasksByProject = await tasksForProjects(projects);
  const summaries = projects.map(p => summarizeProject(p, tasksByProject.get(String(p._id)) || []));
  const tasks = projects.flatMap(p => tasksByProject.get(String(p._id)) || []);
  const memberRows = membersByWs.get(workspaceId) || [];
  const workspace = summarizeWorkspace(w, summaries, tasks, memberRows);
  const now = new Date();
  const roleOf = new Map(memberRows.map(m => [m.userId, m.role]));
  const members: WorkspaceMemberItem[] = workspace.memberIds.map(id => {
    const mine = tasks.filter(t => !isDoneStatus(t.status) && t.assigneeIds.includes(id));
    return { userId: id, role: workspace.ownerId === id ? 'OWNER' : roleOf.get(id) || 'EMPLOYEE', openTasks: mine.length, overdueTasks: mine.filter(t => isOverdue(t, now)).length };
  });
  const open = tasks.filter(t => !isDoneStatus(t.status));
  const upcoming = open.filter(t => t.dueDate).sort((a, b) => a.dueDate!.localeCompare(b.dueDate!)).slice(0, 6);
  const recent = [...tasks].filter(t => t.updatedAt).sort((a, b) => b.updatedAt!.localeCompare(a.updatedAt!)).slice(0, 6);
  const people = await loadPeople([...new Set([...workspace.memberIds, ...summaries.map(p => p.ownerId || ''), ...[...upcoming, ...recent].flatMap(t => t.assigneeIds)].filter(Boolean))]);
  return { workspace, projects: summaries, members, upcoming, recent, people, canManage };
}

export async function getProjectDetail(userId: string, projectId: string): Promise<ProjectDetail | null> {
  if (isDemoMode()) return demoProjectDetail(projectId);
  const pid = oid(projectId);
  if (!pid) return null;
  await dbConnect();
  const p = await Project.collection.findOne({ _id: pid }) as Doc | null;
  if (!p) return null;
  const workspaceId = String(p.workspaceId || p.workspace_id || '');
  if (!(await hasWorkspaceAccess(userId, workspaceId))) return null;
  const statuses = normalizeProjectTaskStatuses(p.taskStatuses || DEFAULT_PROJECT_TASK_STATUSES);
  const [w, raw, people] = await Promise.all([
    oid(workspaceId) ? Workspace.collection.findOne({ _id: oid(workspaceId)! }, { projection: { name: 1 } }) : null,
    Task.collection.find({ projectId: anyIdForm([pid]) }, { projection: TASK_FIELDS }).sort({ createdAt: -1 }).toArray() as Promise<Doc[]>,
    loadPeople(),
  ]);
  const tasks = raw.map(t => toTask(t, statuses));
  return {
    project: { ...summarizeProject(p, tasks), startDate: iso(p.startDate || p.start_date), endDate: iso(p.endDate || p.end_date), taskStatuses: statuses, taskTemplate: p.taskTemplate ? String(p.taskTemplate) : undefined },
    workspace: { id: workspaceId, name: String(w?.name || 'Workspace') },
    tasks,
    people,
  };
}

/** One task with its project's statuses, for the full task page. */
export async function getTaskDetail(userId: string, taskId: string): Promise<{ task: TaskItem; project: { id: string; name: string; statuses: StatusOption[] }; workspace: { id: string; name: string }; people: Person[] } | null> {
  if (isDemoMode()) {
    for (let i = 0x300; i <= 0x307; i++) {
      const d = demoProjectDetail(i.toString(16).padStart(24, '0'));
      const task = d?.tasks.find(t => t.id === taskId);
      if (d && task) return { task, project: { id: d.project.id, name: d.project.name, statuses: d.project.taskStatuses }, workspace: d.workspace, people: d.people };
    }
    return null;
  }
  const tid = oid(taskId);
  if (!tid) return null;
  await dbConnect();
  const t = await Task.collection.findOne({ _id: tid }, { projection: TASK_FIELDS }) as Doc | null;
  if (!t) return null;
  const pid = oid(t.projectId || t.project_id);
  const p = pid ? await Project.collection.findOne({ _id: pid }, { projection: { name: 1, workspaceId: 1, workspace_id: 1, taskStatuses: 1 } }) as Doc | null : null;
  if (!p) return null;
  const workspaceId = String(p.workspaceId || p.workspace_id || '');
  if (!(await hasWorkspaceAccess(userId, workspaceId))) return null;
  const statuses = normalizeProjectTaskStatuses(p.taskStatuses || DEFAULT_PROJECT_TASK_STATUSES);
  const [w, people] = await Promise.all([oid(workspaceId) ? Workspace.collection.findOne({ _id: oid(workspaceId)! }, { projection: { name: 1 } }) : null, loadPeople()]);
  return { task: toTask(t, statuses), project: { id: String(p._id), name: String(p.name || 'Project'), statuses }, workspace: { id: workspaceId, name: String(w?.name || 'Workspace') }, people };
}

/** Every accessible project with its stats, grouped by workspace (the Projects page). */
export async function getProjectDirectory(userId: string): Promise<{ workspaces: { id: string; name: string; projects: ProjectSummary[] }[]; people: Person[] }> {
  if (isDemoMode()) {
    const { workspaces, people } = demoWorkspaces();
    return { people, workspaces: workspaces.map(w => ({ id: w.id, name: w.name, projects: demoWorkspaceDetail(w.id)?.projects || [] })) };
  }
  await dbConnect();
  const ids = await getAccessibleWorkspaceIds(userId);
  const [workspaces, projects] = await Promise.all([
    Workspace.collection.find({ _id: { $in: ids.map(oid).filter(Boolean) as mongoose.Types.ObjectId[] } }, { projection: { name: 1 } }).sort({ name: 1 }).toArray() as Promise<Doc[]>,
    Project.collection.find({ workspaceId: anyIdForm(ids) }, { projection: { name: 1, description: 1, workspaceId: 1, workspace_id: 1, deadline: 1, end_date: 1, status: 1, taskStatuses: 1, ownerId: 1 } }).sort({ updatedAt: -1 }).toArray() as Promise<Doc[]>,
  ]);
  const [tasksByProject, people] = await Promise.all([tasksForProjects(projects), loadPeople()]);
  return {
    people,
    workspaces: workspaces.map(w => ({
      id: String(w._id), name: String(w.name || 'Workspace'),
      projects: projects.filter(p => String(p.workspaceId || p.workspace_id) === String(w._id)).map(p => summarizeProject(p, tasksByProject.get(String(p._id)) || [])),
    })),
  };
}
