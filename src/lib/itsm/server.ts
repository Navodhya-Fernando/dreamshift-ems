import 'server-only';
import mongoose from 'mongoose';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import dbConnect from '@/lib/mongoose';
import User from '@/models/User';
import { signItsmToken, type ItsmIdentity } from './token';

/** ITSM integration settings. Everything is off unless ENABLE_ITSM=true (docs/itsm/ENVIRONMENT_SETUP.md). */
export function itsmConfig() {
  return {
    enabled: process.env.ENABLE_ITSM === 'true',
    apiBaseUrl: (process.env.ITSM_API_BASE_URL || '').replace(/\/+$/, ''),
    jwtSecret: process.env.ITSM_JWT_SECRET || '',
    webhookSecret: process.env.ITSM_EVENTS_WEBHOOK_SECRET || '',
  };
}

export class ItsmAccessError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Resolve the signed-in user and re-read their employment status from MongoDB on every call, so an
 * offboarded person loses ITSM access immediately even though EMS sessions are long-lived JWTs.
 */
export async function currentItsmIdentity(): Promise<ItsmIdentity> {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id || !mongoose.isValidObjectId(id)) throw new ItsmAccessError(401, 'Unauthorized');
  await dbConnect();
  const user = await User.findById(id, { name: 1, email: 1, role: 1, employmentStatus: 1 }).lean<{ name?: string; email?: string; role?: string; employmentStatus?: string }>();
  if (!user?.email) throw new ItsmAccessError(401, 'Unauthorized');
  if (user.employmentStatus === 'LEFT') throw new ItsmAccessError(403, 'This account no longer has access');
  return { id, email: user.email, name: user.name || user.email, role: String(user.role || 'EMPLOYEE').toUpperCase(), employmentStatus: 'ACTIVE' };
}

/** Call the ITSM API as the current user. Used by server components and the /api/itsm proxy. */
export async function itsmFetch(path: string, init: RequestInit & { identity?: ItsmIdentity } = {}) {
  const cfg = itsmConfig();
  if (!cfg.enabled) throw new ItsmAccessError(404, 'Not found');
  if (!cfg.apiBaseUrl) throw new ItsmAccessError(503, 'ITSM_API_BASE_URL is not configured');
  const identity = init.identity || await currentItsmIdentity();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${signItsmToken(identity, cfg.jwtSecret)}`);
  headers.set('Accept', 'application/json');
  return fetch(`${cfg.apiBaseUrl}/api/v1/${path.replace(/^\/+/, '')}`, { ...init, headers, cache: 'no-store', signal: init.signal || AbortSignal.timeout(15_000) });
}
