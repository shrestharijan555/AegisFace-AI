import { desc, eq } from "drizzle-orm";
import { Bell, CheckCheck } from "lucide-react";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireAuthUser } from "@/lib/auth/session";
import {
  markAllNotificationsReadAction,
  markNotificationReadAction,
} from "@/app/actions/notifications";
import { formatSchoolDate } from "@/lib/utils";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function NotificationsPage() {
  const { appUser } = await requireAuthUser();

  let items: Array<{
    id: string;
    title: string;
    message: string;
    type: string;
    isRead: boolean;
    createdAt: Date;
  }> = [];

  try {
    items = await db
      .select({
        id: notifications.id,
        title: notifications.title,
        message: notifications.message,
        type: notifications.type,
        isRead: notifications.isRead,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(eq(notifications.recipientUserId, appUser.id))
      .orderBy(desc(notifications.createdAt))
      .limit(50);
  } catch {
    items = [];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Account, assignment, and attendance updates"
        breadcrumbs={[
          { label: "Dashboard", href: `/dashboard/${appUser.role}` },
          { label: "Notifications" },
        ]}
        actions={
          items.some((i) => !i.isRead) ? (
            <form
              action={async () => {
                "use server";
                await markAllNotificationsReadAction();
              }}
            >
              <Button size="sm" variant="outline" type="submit">
                <CheckCheck className="size-4" />
                Mark All Read
              </Button>
            </form>
          ) : null
        }
      />

      {items.length === 0 ? (
        <EmptyState
          icon={<Bell className="size-5" />}
          title="No notifications yet"
          description="You will be notified here about attendance records, request approvals, and school announcements."
        />
      ) : (
        <Card>
          <CardContent className="divide-y divide-zinc-200 p-0 dark:divide-zinc-800">
            {items.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium">{item.title}</p>
                    {!item.isRead && <Badge>Unread</Badge>}
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    {item.message}
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    {formatSchoolDate(item.createdAt)}
                  </p>
                </div>

                {!item.isRead && (
                  <form
                    action={async () => {
                      "use server";
                      await markNotificationReadAction(item.id);
                    }}
                  >
                    <Button size="sm" variant="ghost" type="submit">
                      Mark Read
                    </Button>
                  </form>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
