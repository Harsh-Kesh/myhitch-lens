"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { markAllNotificationsReadFor, markNotificationReadFor, olderNotifications, type NotificationView } from "@/lib/notifications";

/** Mark one of the current user's own notifications as read. */
export async function markNotificationRead(id: string): Promise<void> {
  const session = await auth();
  if (!session?.user) return;

  await markNotificationReadFor(session.user.id, id);

  revalidatePath("/", "layout");
}

/** The next page of the current user's notifications, older than `before`. */
export async function loadOlderNotifications(before: string): Promise<{ items: NotificationView[]; hasMore: boolean }> {
  const session = await auth();
  if (!session?.user) return { items: [], hasMore: false };
  return olderNotifications(session.user.id, String(before ?? ""));
}

/** Mark every notification the current user has as read. */
export async function markAllNotificationsRead(): Promise<void> {
  const session = await auth();
  if (!session?.user) return;

  await markAllNotificationsReadFor(session.user.id);

  revalidatePath("/", "layout");
}
