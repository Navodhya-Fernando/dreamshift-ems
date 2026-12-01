"use client";
import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Person, StatusOption, TaskItem } from '@/lib/work/types';
import { toastError } from '@/lib/toast';
import TaskPanel from './TaskPanel';
import { updateTask } from './taskApi';

export default function TaskPageView({ initial, project, people }: { initial: TaskItem; project: { id: string; name: string; statuses: StatusOption[] }; people: Person[] }) {
  const router = useRouter();
  const [task, setTask] = useState(initial);
  const patch = useCallback(async (changes: Partial<TaskItem>, body: Record<string, unknown>) => {
    const before = task;
    setTask(t => ({ ...t, ...changes }));
    try { await updateTask(task.id, body); return true; }
    catch (e) { setTask(before); toastError(e instanceof Error ? e.message : 'Could not save that change'); return false; }
  }, [task]);
  return <TaskPanel inline task={task} projectName={project.name} statuses={project.statuses} people={people} onPatch={patch}
    onClose={() => router.back()} onRemoved={() => router.push(`/projects/${project.id}`)} onDuplicated={() => router.push(`/projects/${project.id}`)} />;
}
