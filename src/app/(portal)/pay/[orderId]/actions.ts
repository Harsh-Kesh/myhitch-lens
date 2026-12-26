"use server";

import { auth } from "@/auth";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import { startPortalCheckout, type PortalCheckout } from "@/lib/publicationOrders";

/** The Payment Element's keys for one of the signed-in user's own orders (the order and amount are the server's). */
export async function startCheckout(orderId: string): Promise<PortalCheckout> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in." };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };
  try {
    return await startPortalCheckout(session.user.id, orderId);
  } catch (e) {
    console.error("[pay] checkout couldn't start", e instanceof Error ? e.message : e);
    return { error: "Payment couldn't start. Please try again." };
  }
}
