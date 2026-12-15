-- NexBoard plan 13zz18: academic plan prices and limits move from code into the database, so NexBoard's Commercial
-- section can change them. The rows hold today's values from institutionRules.ts and no price yet.

-- CreateTable
CREATE TABLE "AcademicPlanSetting" (
    "plan" "InstitutionPlan" NOT NULL,
    "label" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "basis" TEXT NOT NULL DEFAULT 'free',
    "amountCents" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'aud',
    "months" INTEGER NOT NULL,
    "members" INTEGER,
    "departments" INTEGER,
    "submissionsPerMonth" INTEGER,
    "scansPerMonth" INTEGER,
    "analyticsExport" BOOLEAN NOT NULL,
    "profilePage" BOOLEAN NOT NULL,
    "support" TEXT NOT NULL,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicPlanSetting_pkey" PRIMARY KEY ("plan")
);

-- CreateTable
CREATE TABLE "AcademicPlanChange" (
    "changeId" TEXT NOT NULL,
    "plan" "InstitutionPlan" NOT NULL,
    "kind" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcademicPlanChange_pkey" PRIMARY KEY ("changeId")
);

-- Today's plans. The pilot is free; the paid plans have no price until NexBoard's Commercial section sets one.
INSERT INTO "AcademicPlanSetting" ("plan", "label", "summary", "basis", "months", "members", "departments", "submissionsPerMonth", "scansPerMonth", "analyticsExport", "profilePage", "support", "updatedAt") VALUES
  ('pilot', 'Pilot', 'Free for 3 months: one department, up to 50 members, a small monthly scan quota.', 'free', 3, 50, 1, 20, 20, false, true, 'help_centre', CURRENT_TIMESTAMP),
  ('department', 'Department', 'A faculty or school: one department, more members and scans, ticket support.', 'quote', 12, 300, 1, 100, 100, false, true, 'tickets', CURRENT_TIMESTAMP),
  ('institution', 'Institution', 'A whole university: all departments, profile page, analytics export, an account manager.', 'quote', 12, 5000, NULL, 500, 500, true, true, 'account_manager', CURRENT_TIMESTAMP),
  ('consortium', 'Consortium', 'Several institutions under one agreement, shared reporting, single sign-on.', 'quote', 12, NULL, NULL, 2000, 2000, true, true, 'account_manager', CURRENT_TIMESTAMP);
