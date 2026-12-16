-- NexBoard plan 13zz40, the open items of the platform data standard:
--
-- 1. LegalNotice: who was emailed about which legal document version (noticeDays), so a retry never emails twice.
-- 2. PlanChangeNotice: who was told about a plan change sent with existingCustomers "move_at_renewal", when they move,
--    and the price they keep until then.
-- 3. LensPlanPrice: the Creator, Professional and Business prices NexBoard set (no row: the price in plans.ts), and
--    Subscription.portalPlanKey, the Portal plan_key a subscription is billed under.
-- 4. Refunds and Stripe's fees: PaymentRefund, and processingCents and paymentRef on paid plan and academic invoices.
--
-- Additive and safe to run twice: nothing is dropped or rewritten, and existing rows keep their values.

-- 1. -------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "LegalNotice" (
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalNotice_pkey" PRIMARY KEY ("documentId","version","userId")
);

-- 2. -------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "PlanChangeNotice" (
    "changeId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "noticeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "moveAt" TIMESTAMP(3) NOT NULL,
    "previousAmountCents" INTEGER,
    "movedAt" TIMESTAMP(3),

    CONSTRAINT "PlanChangeNotice_pkey" PRIMARY KEY ("changeId","customerId")
);
CREATE INDEX IF NOT EXISTS "PlanChangeNotice_movedAt_moveAt_idx" ON "PlanChangeNotice"("movedAt", "moveAt");
CREATE INDEX IF NOT EXISTS "PlanChangeNotice_customerId_idx" ON "PlanChangeNotice"("customerId");

-- 3. -------------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "LensPlanPrice" (
    "changeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "portalPlanKey" TEXT,
    "stripePriceId" TEXT,
    "existingCustomers" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "body" JSONB NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LensPlanPrice_pkey" PRIMARY KEY ("changeId")
);
CREATE INDEX IF NOT EXISTS "LensPlanPrice_itemId_appliedAt_idx" ON "LensPlanPrice"("itemId", "appliedAt");

ALTER TABLE "Subscription" ADD COLUMN IF NOT EXISTS "portalPlanKey" TEXT;

-- 4. -------------------------------------------------------------------------------------------------------------
ALTER TABLE "SubscriptionPayment" ADD COLUMN IF NOT EXISTS "processingCents" INTEGER;
ALTER TABLE "SubscriptionPayment" ADD COLUMN IF NOT EXISTS "paymentRef" TEXT;
CREATE INDEX IF NOT EXISTS "SubscriptionPayment_paymentRef_idx" ON "SubscriptionPayment"("paymentRef");

ALTER TABLE "InstitutionInvoice" ADD COLUMN IF NOT EXISTS "processingCents" INTEGER;
ALTER TABLE "InstitutionInvoice" ADD COLUMN IF NOT EXISTS "paymentRef" TEXT;
CREATE INDEX IF NOT EXISTS "InstitutionInvoice_paymentRef_idx" ON "InstitutionInvoice"("paymentRef");

CREATE TABLE IF NOT EXISTS "PaymentRefund" (
    "id" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "refundedAt" TIMESTAMP(3) NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PaymentRefund_originalId_idx" ON "PaymentRefund"("originalId");
