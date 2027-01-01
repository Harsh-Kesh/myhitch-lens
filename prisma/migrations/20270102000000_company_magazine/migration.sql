-- A company's own magazine: Lens Business companies design, and after MYHitch's approval publish, one issue a month
-- (src/lib/companyMagazine.ts).
--
-- Additive and safe to run twice: three new tables, nothing existing is changed.

CREATE TABLE IF NOT EXISTS "CompanyMagazine" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyMagazine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CompanyMagazineIssue" (
    "id" TEXT NOT NULL,
    "magazineId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "design" JSONB NOT NULL,
    "status" "BusinessPageStatus" NOT NULL DEFAULT 'draft',
    "reviewNote" TEXT,
    "updatedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "reviewedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "published" JSONB,
    "publishedAt" TIMESTAMP(3),
    "liveAt" TIMESTAMP(3),
    "takenDownAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanyMagazineIssue_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "MagazineImageScan" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "uploaderId" TEXT,
    "text" TEXT,
    "problem" TEXT,
    "scannedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MagazineImageScan_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CompanyMagazine_orgId_key" ON "CompanyMagazine"("orgId");
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyMagazine_slug_key" ON "CompanyMagazine"("slug");
CREATE INDEX IF NOT EXISTS "CompanyMagazineIssue_status_idx" ON "CompanyMagazineIssue"("status");
CREATE INDEX IF NOT EXISTS "CompanyMagazineIssue_publishedAt_idx" ON "CompanyMagazineIssue"("publishedAt");
CREATE UNIQUE INDEX IF NOT EXISTS "CompanyMagazineIssue_magazineId_month_key" ON "CompanyMagazineIssue"("magazineId", "month");
CREATE UNIQUE INDEX IF NOT EXISTS "MagazineImageScan_url_key" ON "MagazineImageScan"("url");
CREATE INDEX IF NOT EXISTS "MagazineImageScan_orgId_createdAt_idx" ON "MagazineImageScan"("orgId", "createdAt");

DO $$ BEGIN
    ALTER TABLE "CompanyMagazine" ADD CONSTRAINT "CompanyMagazine_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "CompanyMagazineIssue" ADD CONSTRAINT "CompanyMagazineIssue_magazineId_fkey" FOREIGN KEY ("magazineId") REFERENCES "CompanyMagazine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
