import type { TaskItem } from '@/lib/work/types';
import { normalizePriority } from '@/lib/work/metrics';

/** Thin fetch helpers shared by the project views and the task panel. They throw with the API's message. */
async function call<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: init?.body ? { 'Content-Type': 'application/json', ...init?.headers } : init?.headers });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(j.error || 'Something went wrong. Please try again.');
  return j.data as T;
}

export const updateTask = (id: string, body: Record<string, unknown>) => call(`/api/tasks/${id}`, { method: 'PUT', body: JSON.stringify(body) });
export const deleteTask = (id: string) => call(`/api/tasks/${id}`, { method: 'DELETE' });
export const duplicateTask = (id: string) => call<{ _id?: string; task?: { _id: string } }>(`/api/tasks/${id}/duplicate`, { method: 'POST', body: '{}' });

export type TaskFull = { description: string; subtasks: { title: string; isCompleted: boolean; dueDate?: string }[] };
export async function loadTask(id: string): Promise<TaskFull> {
  const d = await call<{ description?: string; subtasks?: { title: string; isCompleted: boolean; dueDate?: string }[] }>(`/api/tasks/${id}`);
  return { description: d.description || '', subtasks: (d.subtasks || []).map(s => ({ title: s.title, isCompleted: !!s.isCompleted, dueDate: s.dueDate })) };
}

type RawTask = { _id: string; title?: string; status?: string; priority?: string; assigneeIds?: unknown[]; dueDate?: string; startDate?: string; createdAt?: string; updatedAt?: string };
export async function createTask(projectId: string, input: { title: string; status: string; dueDate?: string | null; startDate?: string | null; assigneeIds?: string[]; priority?: string; description?: string }): Promise<TaskItem> {
  const d = await call<RawTask>('/api/tasks', { method: 'POST', body: JSON.stringify({ projectId, priority: 'MEDIUM', subtasks: [], ...input }) });
  return {
    id: String(d._id), title: d.title || input.title, status: d.status || input.status, priority: normalizePriority(d.priority || input.priority),
    assigneeIds: (d.assigneeIds || []).map(String), dueDate: d.dueDate, startDate: d.startDate, createdAt: d.createdAt, updatedAt: d.updatedAt,
    timeSpent: 0, subtaskTotal: 0, subtaskDone: 0, projectId,
  };
}

/** Date input value (YYYY-MM-DD, local) <-> ISO at local noon, so a date never shifts across time zones. */
export const toDateInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const fromDateInput = (v: string) => (v ? new Date(`${v}T12:00:00`).toISOString() : null);
