import { createHmac, randomUUID } from 'node:crypto';

/** Claims EMS vouches for when it calls the ITSM service on a user's behalf (docs/itsm ADR-002). */
export type ItsmIdentity = { id: string; email: string; name: string; role: string; employmentStatus: string };

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/** Sign a short-lived HS256 token for the ITSM service. Server-side only: needs ITSM_JWT_SECRET. */
export function signItsmToken(user: ItsmIdentity, secret: string, opts: { ttlSeconds?: number; now?: number } = {}) {
  if (!secret || secret.length < 32) throw new Error('ITSM_JWT_SECRET must be at least 32 characters');
  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    iss: 'dreamshift-ems', aud: 'dreamshift-itsm', sub: user.id, email: user.email, name: user.name,
    ems_role: user.role, employment_status: user.employmentStatus, iat: now, exp: now + (opts.ttlSeconds ?? 300), jti: randomUUID(),
  }));
  const signature = createHmac('sha256', secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}
