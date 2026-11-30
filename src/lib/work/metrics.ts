import type { ProjectHealth, ProjectStats, TaskItem } from './types';

const DAY = 86_400_000;

export const isDoneStatus = (status?: string | null) => ['DONE', 'COMPLETED'].includes(String(status || '').toUpperCase().replace(/\s+/g, '_'));

/** Normalises any stored priority ("Medium", "high", …) to the four canonical values. */
export function normalizePriority(value?: unknown): TaskItem['priority'] {
  const p = String(value || 'MEDIUM').toUpperCase();
  return p === 'LOW' || p === 'HIGH' || p === 'URGENT' ? p : 'MEDIUM';
}

/** Whole days from `now` to `date` (negative = in the past), comparing calendar days in UTC. */
export function daysUntil(date: string | Date | undefined | null, now: Date = new Date()): number | null {
  if (!date) return null;
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const a = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const b = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.round((a - b) / DAY);
}

export function isOverdue(task: Pick<TaskItem, 'dueDate' | 'status'>, now: Date = new Date()) {
  const d = daysUntil(task.dueDate, now);
  return d !== null && d < 0 && !isDoneStatus(task.status);
}

export function statsFor(tasks: Array<Pick<TaskItem, 'status' | 'dueDate' | 'timeSpent' | 'subtaskTotal' | 'subtaskDone'>>, now: Date = new Date()): ProjectStats {
  let done = 0, overdue = 0, blocked = 0, timeSpent = 0, partial = 0;
  for (const t of tasks) {
    const finished = isDoneStatus(t.status);
    if (finished) done++;
    else {
      if (isOverdue(t, now)) overdue++;
      if (String(t.status).toUpperCase() === 'BLOCKED') blocked++;
      // Open tasks with subtasks contribute their subtask completion to overall progress.
      if (t.subtaskTotal > 0) partial += (t.subtaskDone / t.subtaskTotal) * 0.8;
    }
    timeSpent += Number(t.timeSpent || 0);
  }
  const total = tasks.length;
  return { total, done, open: total - done, overdue, blocked, timeSpent, progress: total ? Math.round(((done + partial) / total) * 100) : 0 };
}

/** On track / at risk / off track, from the deadline, progress and overdue work. */
export function projectHealth(p: { status?: string; deadline?: string; stats: ProjectStats }, now: Date = new Date()): ProjectHealth {
  if (String(p.status).toUpperCase() === 'CLOSED' || (p.stats.total > 0 && p.stats.open === 0)) return 'COMPLETE';
  const days = daysUntil(p.deadline, now);
  if (days !== null && days < 0) return 'OFF_TRACK';
  if (p.stats.blocked > 0 || p.stats.overdue > 0) return 'AT_RISK';
  if (days !== null && days <= 7 && p.stats.progress < 70) return 'AT_RISK';
  return 'ON_TRACK';
}

/**
 * 0–100 workspace health: starts at 100 and loses points for overdue work, blocked work and
 * projects that are behind. Simple on purpose so a manager can explain the number.
 */
export function workspaceHealth(stats: ProjectStats, projectHealths: ProjectHealth[]): number {
  const open = Math.max(1, stats.open);
  const behind = projectHealths.filter(h => h === 'OFF_TRACK').length + 0.5 * projectHealths.filter(h => h === 'AT_RISK').length;
  const score = 100 - 50 * (stats.overdue / open) - 25 * (stats.blocked / open) - 25 * (projectHealths.length ? behind / projectHealths.length : 0);
  return Math.max(0, Math.min(100, Math.round(score)));
}

export const HEALTH_LABEL: Record<ProjectHealth, string> = { ON_TRACK: 'On track', AT_RISK: 'At risk', OFF_TRACK: 'Off track', COMPLETE: 'Complete' };

export function scoreLabel(score: number) { return score >= 80 ? 'Healthy' : score >= 60 ? 'Watch' : 'At risk'; }

/** "2h 05m", "45m", "0m" */
export function formatDuration(seconds: number) {
  const s = Math.max(0, Math.round(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/** Friendly due label + tone for chips. */
export function dueLabel(date: string | undefined, status: string, now: Date = new Date()): { text: string; tone: 'late' | 'today' | 'soon' | 'later' | 'none' | 'done' } {
  if (isDoneStatus(status)) return { text: 'Done', tone: 'done' };
  const d = daysUntil(date, now);
  if (d === null) return { text: 'No due date', tone: 'none' };
  if (d < 0) return { text: `${-d} day${d < -1 ? 's' : ''} late`, tone: 'late' };
  if (d === 0) return { text: 'Today', tone: 'today' };
  if (d === 1) return { text: 'Tomorrow', tone: 'soon' };
  const dt = new Date(date as string);
  return { text: dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }), tone: d <= 7 ? 'soon' : 'later' };
}

export function shortDate(date?: string) {
  if (!date) return '—';
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
