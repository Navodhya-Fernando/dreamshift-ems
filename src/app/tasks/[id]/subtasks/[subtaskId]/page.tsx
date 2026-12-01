import { redirect } from 'next/navigation';

/** Subtasks are edited inside their task now. */
export default async function SubtaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/tasks/${id}`);
}
