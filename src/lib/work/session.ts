import 'server-only';
import { getServerSession } from 'next-auth';
import { redirect } from 'next/navigation';
import { authOptions } from '@/lib/auth';

/** The signed-in user's id for server pages; sends anyone else to sign in. */
export async function requireUserId() {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id;
  if (!id) redirect('/auth/signin');
  return id;
}
