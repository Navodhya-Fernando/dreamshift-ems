/** Plain, serialisable shapes passed from server pages to client components. Dates are ISO strings. */

export type Person = { id: string; name: string; email: string; image?: string; title?: string };

export type StatusOption = { key: string; label: string };

export type TaskItem = {
  id: string;
  title: string;
  status: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  assigneeIds: string[];
  dueDate?: string;
  startDate?: string;
  endDate?: string;
  createdAt?: string;
  updatedAt?: string;
  timeSpent: number;
  subtaskTotal: number;
  subtaskDone: number;
  projectId: string;
};

export type ProjectHealth = 'ON_TRACK' | 'AT_RISK' | 'OFF_TRACK' | 'COMPLETE';

export type ProjectStats = { total: number; done: number; open: number; overdue: number; blocked: number; timeSpent: number; progress: number };

export type ProjectSummary = {
  id: string;
  name: string;
  description?: string;
  deadline?: string;
  status: 'ACTIVE' | 'CLOSED';
  ownerId?: string;
  stats: ProjectStats;
  health: ProjectHealth;
};

export type WorkspaceSummary = {
  id: string;
  name: string;
  ownerId?: string;
  memberIds: string[];
  projectCount: number;
  stats: ProjectStats;
  healthScore: number;
};

export type WorkspaceMemberItem = { userId: string; role: string; openTasks: number; overdueTasks: number };

export type WorkspaceDetail = {
  workspace: WorkspaceSummary;
  projects: ProjectSummary[];
  members: WorkspaceMemberItem[];
  upcoming: TaskItem[];
  recent: TaskItem[];
  people: Person[];
  canManage: boolean;
};

export type ProjectDetail = {
  project: ProjectSummary & { startDate?: string; endDate?: string; taskStatuses: StatusOption[]; taskTemplate?: string };
  workspace: { id: string; name: string };
  tasks: TaskItem[];
  people: Person[];
};

export type MyTask = TaskItem & { projectName: string; workspaceName: string };
export type MyProject = { id: string; name: string; workspaceName: string; statuses: StatusOption[]; closed: boolean };
export type InboxItem = { id: string; type: 'assignment' | 'mention' | 'deadline' | 'system'; title: string; message: string; link?: string; isRead: boolean; createdAt: string };
export type MyWork = {
  me: Person | null;
  open: MyTask[];
  /** Completed in the last 14 days; older ones load on demand. */
  done: MyTask[];
  projects: MyProject[];
  people: Person[];
  loggedThisWeek: number;
  loggedToday: number;
};

export type TimeEntryItem = { id: string; taskId: string; taskTitle: string; projectId: string; projectName: string; workspaceName: string; start: string; end: string; seconds: number; note: string; source: 'TIMER' | 'MANUAL' };
export type Timesheet = { from: string; to: string; entries: TimeEntryItem[]; tasks: MyTask[]; recentTaskIds: string[] };

export type PersonStats = { id: string; name: string; email: string; title?: string; seconds: number; done: number; open: number; overdue: number; topProject?: string };
export type Analytics = {
  rangeDays: number;
  /** Your hours per day for the range (oldest first) and per project. */
  myDaily: { day: string; seconds: number }[];
  myByProject: { name: string; workspace: string; seconds: number }[];
  myDonePerWeek: { week: string; done: number; onTime: number }[];
  mine: { seconds: number; done: number; onTimeRate: number | null; open: number; overdue: number };
  /** Team view, for company and workspace admins only. */
  team?: { people: PersonStats[]; byProject: { name: string; workspace: string; seconds: number; people: number }[]; seconds: number };
};

export type ProfileData = {
  me: Person & { role: string; joined?: string; linkedin?: string; contractEnds?: string };
  history: { title: string; from: string; to?: string; note?: string }[];
  workspaces: { id: string; name: string; role: string }[];
  work: { open: number; overdue: number; doneRecent: number; loggedWeek: number };
};
