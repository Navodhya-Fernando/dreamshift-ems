import 'server-only';
import dbConnect from '@/lib/mongoose';
import Task from '@/models/Task';
import { runDueRecurringTasks } from '@/lib/runRecurringTasks';

/**
 * Vercel's free plan runs the scheduled job once a day, so a missed or failed run used to delay recurring tasks
 * by a whole day. Normal app traffic now also triggers a run, at most once every 15 minutes across all servers
 * (a lock document) and once every 5 minutes per server (memory), so this costs almost nothing per request.
 * Creating tasks is idempotent: each rule only advances when its nextRunAt still matches.
 */
const LOCAL_GAP_MS = 5 * 60_000;
const SHARED_GAP_MS = 15 * 60_000;
let lastLocalKick = 0;

export async function kickRecurringTasks(now = new Date()) {
  if (now.getTime() - lastLocalKick < LOCAL_GAP_MS) return;
  lastLocalKick = now.getTime();
  try {
    await dbConnect();
    const locks = Task.db.collection<{ _id: string; runAt: Date }>('job_locks');
    try {
      await locks.findOneAndUpdate(
        { _id: 'recurring-tasks', $or: [{ runAt: { $lt: new Date(now.getTime() - SHARED_GAP_MS) } }, { runAt: { $exists: false } }] },
        { $set: { runAt: now } },
        { upsert: true },
      );
    } catch (error) {
      if ((error as { code?: number }).code === 11000) return; // another server ran it recently
      throw error;
    }
    await runDueRecurringTasks(now);
  } catch (error) {
    console.error('Recurring tasks (opportunistic run) failed', error);
  }
}
