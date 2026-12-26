import { notFound, redirect } from "next/navigation";

import { auth } from "@/auth";
import { ViewHeader } from "@/components/ui/ViewHeader";
import { formatAud } from "@/lib/plans";
import { prisma } from "@/lib/prisma";

import { OrderCheckout } from "./OrderCheckout";

/**
 * Paying for an approved article or ad through the Business Portal (the same Stripe platform that bills the plans):
 * Stripe's Payment Element, on Lens's own page. What is paid and how much come from the order on the server.
 */
export default async function PayOrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  const session = await auth();
  if (!session?.user) redirect("/auth/login");
  const { orderId } = await params;
  const order = await prisma.publicationOrder.findUnique({
    where: { id: orderId },
    select: { userId: true, status: true, description: true, amountCents: true, articleId: true },
  });
  if (!order || order.userId !== session.user.id) notFound();
  const back = order.articleId ? "/submit-article" : "/advertise";
  if (order.status === "paid") redirect(`${back}?paid=1`);

  return (
    <>
      <ViewHeader title="Pay and publish" subtitle="A one-time payment to MYHitch. Nothing renews." />
      <OrderCheckout orderId={orderId} description={order.description} amount={formatAud(order.amountCents)} backHref={back} />
    </>
  );
}
