"use client";
import { signOut } from 'next-auth/react';
import Icon from '@/components/ui/Icon';
import { clearOfflineData } from '@/lib/offline';

export default function SignOutButton() {
  return <button type="button" className="btn" onClick={async () => { await clearOfflineData(); await signOut({ callbackUrl: '/auth/signin' }); }}><Icon name="logout" size={16} />Sign out</button>;
}
