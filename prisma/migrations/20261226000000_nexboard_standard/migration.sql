-- NexBoard plan 13zz40: Lens serves the whole platform data standard (plans, legal, revenue).
--
-- 1. AcademicPlanChange keeps the standard's plan changes too: a change with a later effectiveFrom waits (appliedAt
--    null) and is applied when due; the answer sent is kept for GET /api/nexboard/plans/changes/{changeId}.
-- 2. LegalDocumentVersion, LegalAcceptance, LegalMatterDecision: the documents NexBoard sends, who accepted them, and
--    MYHitch Legal's decisions on Lens's matters.
-- 3. SubscriptionEvent: the history of every Lens plan subscription, written by a trigger on "Subscription" (the
--    app never writes it), plus a "started" event for every subscription paid today.
-- 4. SubscriptionPayment: each paid Lens plan invoice, from the billing webhook.
--
-- Additive only: nothing is dropped or rewritten, and existing rows keep their values.

-- 1. -------------------------------------------------------------------------------------------------------------
ALTER TABLE "AcademicPlanChange" ALTER COLUMN "appliedAt" DROP NOT NULL,
  ADD COLUMN "effectiveFrom" TIMESTAMP(3),
  ADD COLUMN "pendingUpdate" JSONB,
  ADD COLUMN "result" JSONB;
CREATE INDEX "AcademicPlanChange_appliedAt_effectiveFrom_idx" ON "AcademicPlanChange"("appliedAt", "effectiveFrom");

-- 2. -------------------------------------------------------------------------------------------------------------
CREATE TABLE "LegalDocumentVersion" (
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "sendId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "body" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "summaryOfChanges" TEXT,
    "acceptance" TEXT NOT NULL,
    "noticeDays" INTEGER NOT NULL DEFAULT 0,
    "approvedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalDocumentVersion_pkey" PRIMARY KEY ("documentId","version")
);
CREATE UNIQUE INDEX "LegalDocumentVersion_sendId_key" ON "LegalDocumentVersion"("sendId");
CREATE INDEX "LegalDocumentVersion_type_idx" ON "LegalDocumentVersion"("type");

CREATE TABLE "LegalAcceptance" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalAcceptance_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LegalAcceptance_userId_documentId_version_key" ON "LegalAcceptance"("userId", "documentId", "version");
CREATE INDEX "LegalAcceptance_documentId_version_idx" ON "LegalAcceptance"("documentId", "version");

CREATE TABLE "LegalMatterDecision" (
    "decisionId" TEXT NOT NULL,
    "matterId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "amountCents" INTEGER,
    "reasons" TEXT NOT NULL,
    "messageToParties" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "carriedOutAt" TIMESTAMP(3),
    "matterStatus" TEXT NOT NULL,
    "refusal" JSONB,
    "manualSteps" JSONB NOT NULL DEFAULT '[]',
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LegalMatterDecision_pkey" PRIMARY KEY ("decisionId")
);
CREATE INDEX "LegalMatterDecision_matterId_receivedAt_idx" ON "LegalMatterDecision"("matterId", "receivedAt");

-- 3. -------------------------------------------------------------------------------------------------------------
CREATE TABLE "SubscriptionEvent" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "subscriptionId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "plan" "PlanCode" NOT NULL,
    "previousPlan" "PlanCode",
    "interval" "BillingInterval",
    "extraSeats" INTEGER NOT NULL DEFAULT 0,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SubscriptionEvent_recordedAt_id_idx" ON "SubscriptionEvent"("recordedAt", "id");
CREATE INDEX "SubscriptionEvent_subscriptionId_idx" ON "SubscriptionEvent"("subscriptionId");

-- What a change to a "Subscription" row means. A row is paid while its plan is not free and its status is active or
-- past_due. One update can mean more than one event (a cancellation asked for in the same update as a failed payment).
-- Lens stores times as UTC without a zone, so the clock is read in UTC, to the millisecond.
CREATE OR REPLACE FUNCTION lens_subscription_history() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  now_utc timestamp(3) := (clock_timestamp() AT TIME ZONE 'UTC');
  was_paid boolean := TG_OP = 'UPDATE' AND OLD."plan" <> 'free' AND OLD."status" IN ('active', 'past_due');
  is_paid boolean := NEW."plan" <> 'free' AND NEW."status" IN ('active', 'past_due');
  rank_old int;
  rank_new int;
BEGIN
  IF is_paid AND NOT was_paid THEN
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'started', NEW."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' OR NOT was_paid THEN
    RETURN NEW;
  END IF;

  -- it was paid before this update
  IF NOT is_paid AND NEW."status" <> 'past_due' THEN
    -- ended (canceled, or back to Free): the plan it ended on is the one before
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'ended', OLD."plan", OLD."interval", OLD."extraSeats", now_utc, now_utc);
    RETURN NEW;
  END IF;

  rank_old := array_position(ARRAY['free', 'creator', 'professional', 'business'], OLD."plan"::text);
  rank_new := array_position(ARRAY['free', 'creator', 'professional', 'business'], NEW."plan"::text);
  IF rank_new <> rank_old OR NEW."interval" IS DISTINCT FROM OLD."interval" THEN
    -- a higher plan, or the same plan moved to yearly, is an upgrade
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "previousPlan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", CASE WHEN rank_new > rank_old OR (rank_new = rank_old AND NEW."interval" = 'year') THEN 'upgraded' ELSE 'downgraded' END,
            NEW."plan", OLD."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
  ELSIF NEW."currentPeriodEnd" > OLD."currentPeriodEnd" AND NEW."status" = 'active' THEN
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'renewed', NEW."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
  END IF;

  IF NEW."status" = 'past_due' AND OLD."status" = 'active' THEN
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'payment_failed', NEW."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
  ELSIF NEW."status" = 'active' AND OLD."status" = 'past_due' THEN
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'payment_recovered', NEW."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
  END IF;

  IF NEW."cancelAtPeriodEnd" AND NOT OLD."cancelAtPeriodEnd" THEN
    INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
    VALUES (NEW."id", 'cancel_requested', NEW."plan", NEW."interval", NEW."extraSeats", now_utc, now_utc);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS "Subscription_history" ON "Subscription";
CREATE TRIGGER "Subscription_history" AFTER INSERT OR UPDATE ON "Subscription"
  FOR EACH ROW EXECUTE FUNCTION lens_subscription_history();

-- Every subscription paid today starts its history now, dated by its row's last change (Lens kept no start date).
INSERT INTO "SubscriptionEvent" ("subscriptionId", "event", "plan", "interval", "extraSeats", "occurredAt", "recordedAt")
SELECT s."id", 'started', s."plan", s."interval", s."extraSeats", s."updatedAt", (clock_timestamp() AT TIME ZONE 'UTC')
FROM "Subscription" s
WHERE s."plan" <> 'free' AND s."status" IN ('active', 'past_due');

-- 4. -------------------------------------------------------------------------------------------------------------
CREATE TABLE "SubscriptionPayment" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "plan" "PlanCode" NOT NULL,
    "interval" "BillingInterval",
    "grossCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'AUD',
    "paidAt" TIMESTAMP(3) NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPayment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SubscriptionPayment_recordedAt_idx" ON "SubscriptionPayment"("recordedAt");
