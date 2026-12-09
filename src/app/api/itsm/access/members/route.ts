import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongoose';
import User from '@/models/User';
import { itsmConfig, itsmFetch, ItsmAccessError } from '@/lib/itsm/server';

// Add an EMS employee to an ITSM access group. EMS stays the source of identity: the name and
// email sent to ITSM come from the EMS directory, never from the browser. ITSM checks that the
// caller is an access admin.
const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });

export async function POST(req: Request) {
  if (!itsmConfig().enabled) return fail(404, 'Not found');
  try {
    const body = (await req.json().catch(() => ({}))) as { group?: string; userId?: string };
    if (!body.group || !/^[a-z][a-z0-9_]{1,59}$/.test(body.group)) return fail(400, 'Invalid group');
    if (!body.userId || !mongoose.isValidObjectId(body.userId)) return fail(400, 'Invalid person');
    await dbConnect();
    const u = await User.findById(body.userId, { name: 1, email: 1, employmentStatus: 1 }).lean<{ name: string; email: string; employmentStatus?: string }>();
    if (!u || u.employmentStatus === 'LEFT') return fail(404, 'No active employee with that id');
    const r = await itsmFetch(`admin/iam/groups/${body.group}/members/${body.userId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: u.name, email: u.email }),
    });
    return new NextResponse(await r.text(), { status: r.status, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    if (e instanceof ItsmAccessError) return fail(e.status, e.message);
    return fail(502, 'The service desk is not reachable');
  }
}
