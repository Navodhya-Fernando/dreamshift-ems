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

/** The signed-in user with their platform role (for pages that show more to managers). */
export async function requireUser() {
  const session = await getServerSession(authOptions);
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id) redirect('/auth/signin');
  return { id: user.id, role: String(user.role || 'EMPLOYEE') };
}
