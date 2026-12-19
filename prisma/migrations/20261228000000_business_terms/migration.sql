-- NexBoard plan 13zz66, business accounts and their own terms (account_terms_v1): one row per terms request NexBoard
-- sent for one business (a company or a Lens Academic institution): its fee rate, its subscription adjustment, when
-- they apply, and what Lens did with them.
--
-- Additive and safe to run twice: one new table, nothing existing is changed.

CREATE TABLE IF NOT EXISTS "BusinessTerms" (
    "termsId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "feeRateBp" INTEGER,
    "feeAmountCents" INTEGER,
    "subscriptionAdjustBp" INTEGER,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveUntil" TIMESTAMP(3),
    "reason" TEXT,
    "status" TEXT NOT NULL,
    "appliedAt" TIMESTAMP(3),
    "noticeSentAt" TIMESTAMP(3),
    "syncedTo" TEXT,
    "endedAt" TIMESTAMP(3),
    "body" JSONB NOT NULL,
    "result" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessTerms_pkey" PRIMARY KEY ("termsId")
);
CREATE INDEX IF NOT EXISTS "BusinessTerms_accountId_effectiveFrom_idx" ON "BusinessTerms"("accountId", "effectiveFrom");
CREATE INDEX IF NOT EXISTS "BusinessTerms_status_idx" ON "BusinessTerms"("status");
