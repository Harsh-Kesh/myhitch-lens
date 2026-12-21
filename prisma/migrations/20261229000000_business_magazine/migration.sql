-- MYHitch Lens Business magazine: Lens Business companies design their own page for each monthly issue in the
-- Edit Studio; MYHitch staff approve the pages and release the issue (src/lib/businessMagazine.ts).
--
-- Additive and safe to run twice: one enum and two new tables, nothing existing is changed.

DO $$ BEGIN
    CREATE TYPE "BusinessPageStatus" AS ENUM ('draft', 'submitted', 'changes_requested', 'approved');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "BusinessIssue" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "title" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessIssue_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "BusinessMagazinePage" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "design" JSONB NOT NULL,
    "status" "BusinessPageStatus" NOT NULL DEFAULT 'draft',
    "reviewNote" TEXT,
    "updatedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessMagazinePage_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BusinessIssue_month_key" ON "BusinessIssue"("month");
CREATE INDEX IF NOT EXISTS "BusinessMagazinePage_issueId_status_idx" ON "BusinessMagazinePage"("issueId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "BusinessMagazinePage_orgId_issueId_key" ON "BusinessMagazinePage"("orgId", "issueId");

DO $$ BEGIN
    ALTER TABLE "BusinessMagazinePage" ADD CONSTRAINT "BusinessMagazinePage_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "BusinessMagazinePage" ADD CONSTRAINT "BusinessMagazinePage_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "BusinessIssue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
