"use client";

import { SessionProvider } from "next-auth/react";
import type { Session } from "next-auth";

/** The server passes the already-decoded session in, so pages don't wait for /api/auth/session before loading data. */
export default function AuthProvider({ children, session }: { children: React.ReactNode; session?: Session | null }) {
  return <SessionProvider session={session} refetchOnWindowFocus={false}>{children}</SessionProvider>;
}
