import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import dbConnect from '@/lib/mongoose';
import { hasAdminAccess } from '@/lib/roles.server';
import { getInbox, getMyWork } from '@/lib/work/mine';
import { getWorkspaceDirectory } from '@/lib/work/data';

export const dynamic = 'force-dynamic';

const ms = (start: number) => Math.round((performance.now() - start) * 10) / 10;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

/**
 * Read-only performance diagnostics for company admins. Measures, from inside the running server,
 * how far the database is (round-trip time), whether the connection was cold, and how long the
 * Home and Workspaces data loads take. Returns timings and collection sizes only, no user data.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || !(await hasAdminAccess(userId))) return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });

  const coldStart = mongoose.connection.readyState !== 1;
  let t = performance.now();
  await dbConnect();
  const connectMs = ms(t);
  const db = mongoose.connection.db!;

  const pings: number[] = [];
  for (let i = 0; i < 5; i++) { t = performance.now(); await db.admin().ping(); pings.push(ms(t)); }

  t = performance.now(); await getMyWork(userId); const homeMs = ms(t);
  t = performance.now(); await getInbox(userId, 50); const inboxMs = ms(t);
  t = performance.now(); await getWorkspaceDirectory(userId); const workspacesMs = ms(t);

  const sizes: Record<string, number> = {};
  for (const name of ['users', 'tasks', 'projects', 'workspaces', 'messages', 'notifications', 'timeentries']) {
    sizes[name] = await db.collection(name).estimatedDocumentCount().catch(() => -1);
  }
  const rtt = median(pings);
  return NextResponse.json({
    success: true,
    data: {
      serverRegion: process.env.VERCEL_REGION || 'unknown (not on Vercel)',
      coldStart, connectMs,
      databaseRoundTripMs: { median: rtt, min: Math.min(...pings), samples: pings },
      pageDataMs: { home: homeMs, inbox: inboxMs, workspaces: workspacesMs },
      collectionSizes: sizes,
      reading: rtt > 60
        ? 'The database is far from the server: every query pays this round trip. Put the server and database in the same region.'
        : 'Database distance is fine; slow pages come from the queries or the browser side.',
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}
