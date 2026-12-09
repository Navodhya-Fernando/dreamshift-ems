import 'server-only';
import { notFound } from 'next/navigation';
import { requireUserId } from '@/lib/work/session';
import { itsmConfig } from './server';

/** Guard for ITSM pages: 404 unless ENABLE_ITSM=true, sign-in required. Data access is enforced by the ITSM API. */
export async function requireItsmPage() {
  if (!itsmConfig().enabled) notFound();
  return requireUserId();
}

/** Fetch ITSM data during server render so screens arrive with content (no client waterfall).
 *  Returns null on any failure; the client component then loads and shows a proper error. */
export async function itsmInitial<T>(path: string): Promise<T | null> {
  const { itsmFetch } = await import('./server');
  try {
    const r = await itsmFetch(path, { signal: AbortSignal.timeout(4000) });
    return r.ok ? (await r.json()) as T : null;
  } catch { return null; }
}
