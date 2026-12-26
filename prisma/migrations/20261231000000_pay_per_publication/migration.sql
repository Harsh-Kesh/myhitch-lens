-- Pay per publication and one-time advertising (MYHitch Lens developer specification v1.0). Additive only.

ALTER TABLE "Article"
  ADD COLUMN "publishTier" "PlanCode",
  ADD COLUMN "publishFeeCents" INTEGER;

CREATE TYPE "PublicationOrderStatus" AS ENUM ('awaiting', 'paid', 'canceled', 'refunded');
CREATE TYPE "AdBookingStatus" AS ENUM ('submitted', 'changes_requested', 'rejected', 'approved', 'booked', 'unallocated', 'withdrawn');

CREATE TABLE "AdBooking" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "issueMonth" TEXT NOT NULL,
    "brand" TEXT NOT NULL,
    "destinationUrl" TEXT NOT NULL,
    "creativeUrl" TEXT,
    "headline" TEXT,
    "notes" TEXT,
    "priceCents" INTEGER NOT NULL,
    "status" "AdBookingStatus" NOT NULL DEFAULT 'submitted',
    "holdUntil" TIMESTAMP(3),
    "reviewNote" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AdBooking_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdBooking_issueMonth_format_status_idx" ON "AdBooking"("issueMonth", "format", "status");
CREATE INDEX "AdBooking_userId_idx" ON "AdBooking"("userId");
CREATE INDEX "AdBooking_status_idx" ON "AdBooking"("status");

CREATE TABLE "PublicationOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "articleId" TEXT,
    "adBookingId" TEXT,
    "sku" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'aud',
    "status" "PublicationOrderStatus" NOT NULL DEFAULT 'awaiting',
    "provider" TEXT,
    "stripeSessionId" TEXT,
    "paymentRef" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PublicationOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PublicationOrder_stripeSessionId_key" ON "PublicationOrder"("stripeSessionId");
CREATE INDEX "PublicationOrder_userId_status_idx" ON "PublicationOrder"("userId", "status");
CREATE INDEX "PublicationOrder_articleId_idx" ON "PublicationOrder"("articleId");
CREATE INDEX "PublicationOrder_adBookingId_idx" ON "PublicationOrder"("adBookingId");
-- At most one open or paid order per article / per ad booking, so a double click or two tabs can't pay twice.
CREATE UNIQUE INDEX "PublicationOrder_one_live_per_article" ON "PublicationOrder"("articleId") WHERE "articleId" IS NOT NULL AND "status" IN ('awaiting', 'paid');
CREATE UNIQUE INDEX "PublicationOrder_one_live_per_ad" ON "PublicationOrder"("adBookingId") WHERE "adBookingId" IS NOT NULL AND "status" IN ('awaiting', 'paid');
ALTER TABLE "PublicationOrder" ADD CONSTRAINT "PublicationOrder_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "Article"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PublicationOrder" ADD CONSTRAINT "PublicationOrder_adBookingId_fkey" FOREIGN KEY ("adBookingId") REFERENCES "AdBooking"("id") ON DELETE SET NULL ON UPDATE CASCADE;
