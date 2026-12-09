import 'server-only';
import { notFound } from 'next/navigation';
import { requireUserId } from '@/lib/work/session';
import { itsmConfig } from './server';

/** Guard for ITSM pages: 404 unless ENABLE_ITSM=true, sign-in required. Data access is enforced by the ITSM API. */
export async function requireItsmPage() {
  if (!itsmConfig().enabled) notFound();
  return requireUserId();
}
