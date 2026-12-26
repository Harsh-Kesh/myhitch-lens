"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { createAdBooking, resubmitAdBooking, withdrawAdBooking, type AdBookingInput, type AdResult } from "@/lib/adBookings";
import { isSuspended, SUSPENDED_MESSAGE } from "@/lib/authGuards";
import { startAdPayment, type PayStart } from "@/lib/publicationOrders";

async function advertiser(): Promise<{ id: string; email: string | null } | { error: string }> {
  const session = await auth();
  if (!session?.user) return { error: "Please sign in." };
  if (session.user.role === "editor" || session.user.role === "admin") return { error: "Staff accounts don't book ads." };
  if (await isSuspended(session.user.id)) return { error: SUSPENDED_MESSAGE };
  return { id: session.user.id, email: session.user.email ?? null };
}

export async function bookAd(input: AdBookingInput): Promise<AdResult> {
  const who = await advertiser();
  if ("error" in who) return who;
  const r = await createAdBooking(who.id, input);
  if ("ok" in r) revalidatePath("/advertise");
  return r;
}

export async function changeAd(bookingId: string, input: AdBookingInput): Promise<AdResult> {
  const who = await advertiser();
  if ("error" in who) return who;
  const r = await resubmitAdBooking(who.id, bookingId, input);
  if ("ok" in r) revalidatePath("/advertise");
  return r;
}

export async function withdrawAd(bookingId: string): Promise<AdResult> {
  const who = await advertiser();
  if ("error" in who) return who;
  const r = await withdrawAdBooking(who.id, bookingId);
  if ("ok" in r) revalidatePath("/advertise");
  return r;
}

export async function payForAd(bookingId: string): Promise<PayStart> {
  const who = await advertiser();
  if ("error" in who) return who;
  try {
    const r = await startAdPayment(who.id, bookingId, who.email);
    if ("paid" in r) revalidatePath("/advertise");
    return r;
  } catch (e) {
    console.error("[payForAd]", e instanceof Error ? e.message : e);
    return { error: "Payment couldn't start. Please try again." };
  }
}
