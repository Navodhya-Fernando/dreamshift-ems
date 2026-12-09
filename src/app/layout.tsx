import type { Metadata, Viewport } from "next";
import "@/styles/tokens.css";
import "./globals.css";
import "@/components/work/work.css";
import AppShell from "@/components/layout/AppShell";
import AuthProvider from "@/components/AuthProvider";
import RegisterServiceWorker from "@/components/layout/RegisterServiceWorker";
import { themeBootScript } from "@/components/theme/theme";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export const metadata: Metadata = {
  title: "DreamShift EMS",
  description: "Projects, time and team in one place",
  manifest: "/manifest.webmanifest",
  icons: { apple: [{ url: "/app-icons/180.png", sizes: "180x180", type: "image/png" }], icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/app-icons/192.png", sizes: "192x192", type: "image/png" }] },
  appleWebApp: { capable: true, title: "DreamShift EMS", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9eef8" },
    { media: "(prefers-color-scheme: dark)", color: "#060c1c" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body suppressHydrationWarning>
        <div className="ds-wall" aria-hidden="true"><i /><i /><i /><i /></div>
        <RegisterServiceWorker />
        <AuthProvider session={session}>
          <AppShell features={{ itsm: process.env.ENABLE_ITSM === 'true' }}>{children}</AppShell>
        </AuthProvider>
      </body>
    </html>
  );
}
