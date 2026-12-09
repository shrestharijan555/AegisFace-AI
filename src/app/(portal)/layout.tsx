import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireAuthUser } from "@/lib/auth/session";
import { AppShell } from "@/components/layout/app-shell";

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { appUser } = await requireAuthUser();

  let unreadCount = 0;
  try {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(notifications)
      .where(
        and(
          eq(notifications.recipientUserId, appUser.id),
          eq(notifications.isRead, false)
        )
      );
    unreadCount = row?.count ?? 0;
  } catch {
    unreadCount = 0;
  }

  return (
    <AppShell user={appUser} unreadNotifications={unreadCount}>
      {children}
    </AppShell>
  );
}
