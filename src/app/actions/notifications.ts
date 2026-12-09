"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { getAppUser } from "@/lib/auth/session";
import type { ActionResult } from "@/types";

export async function markNotificationReadAction(
  notificationId: string
): Promise<ActionResult> {
  const session = await getAppUser();
  if (!session) {
    return { success: false, error: "Authentication required." };
  }
  if (!z.string().uuid().safeParse(notificationId).success) {
    return { success: false, error: "Invalid notification ID." };
  }

  try {
    await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(
        and(
          eq(notifications.id, notificationId),
          eq(notifications.recipientUserId, session.appUser.id)
        )
      );

    revalidatePath("/notifications");
    return { success: true };
  } catch {
    return { success: false, error: "Could not mark notification as read." };
  }
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  const session = await getAppUser();
  if (!session) {
    return { success: false, error: "Authentication required." };
  }

  await db
    .update(notifications)
    .set({ isRead: true, readAt: new Date() })
    .where(
      and(
        eq(notifications.recipientUserId, session.appUser.id),
        eq(notifications.isRead, false)
      )
    );

  revalidatePath("/notifications");
  return { success: true };
}
