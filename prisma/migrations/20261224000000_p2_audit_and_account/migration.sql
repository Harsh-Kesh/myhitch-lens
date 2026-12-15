-- P2 audit items: staff audit log, account deletion marker, comment reporters, invoice safety, one live supervision
-- request per student and lecturer. Every statement is safe to re-run.

-- 1. Staff audit log (lib/staffAudit.ts). No foreign key to User on purpose: rows outlive deleted accounts.
CREATE TABLE IF NOT EXISTS "StaffAuditLog" (
    "id" TEXT NOT NULL,
    "actorId" TEXT,
    "actorName" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "summary" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffAuditLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "StaffAuditLog_createdAt_idx" ON "StaffAuditLog"("createdAt");
CREATE INDEX IF NOT EXISTS "StaffAuditLog_targetType_targetId_idx" ON "StaffAuditLog"("targetType", "targetId");
CREATE INDEX IF NOT EXISTS "StaffAuditLog_actorId_createdAt_idx" ON "StaffAuditLog"("actorId", "createdAt");

-- 2. Self-service account deletion (lib/accountData.ts) scrubs the row and stamps it.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

-- 3. Who reported a comment or article (one open report per person and target).
ALTER TABLE "ModerationFlag" ADD COLUMN IF NOT EXISTS "reporterId" TEXT;

-- 4. Deleting an institution must not wipe its invoices: RESTRICT instead of CASCADE.
ALTER TABLE "InstitutionInvoice" DROP CONSTRAINT IF EXISTS "InstitutionInvoice_institutionId_fkey";
ALTER TABLE "InstitutionInvoice" ADD CONSTRAINT "InstitutionInvoice_institutionId_fkey"
    FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 5. At most one live (pending or accepted) supervision request per student and lecturer, so a double submit can't
--    create two. Older duplicates (from before this index) are closed first, keeping the accepted one, else the
--    newest, of each pair: a duplicate pending request is cancelled, a duplicate accepted one ended.
UPDATE "SupervisionRequest" r
SET "status" = CASE WHEN r."status" = 'accepted' THEN 'ended' ELSE 'cancelled' END,
    "endedAt" = CASE WHEN r."status" = 'accepted' THEN CURRENT_TIMESTAMP ELSE r."endedAt" END,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE r."status" IN ('pending', 'accepted')
  AND EXISTS (
    SELECT 1 FROM "SupervisionRequest" n
    WHERE n."studentId" = r."studentId" AND n."lecturerId" = r."lecturerId"
      AND n."status" IN ('pending', 'accepted')
      AND (n."status" = 'accepted' AND r."status" = 'pending'
           OR n."status" = r."status" AND (n."createdAt" > r."createdAt" OR (n."createdAt" = r."createdAt" AND n."id" > r."id")))
  );
CREATE UNIQUE INDEX IF NOT EXISTS "SupervisionRequest_one_live_per_pair"
    ON "SupervisionRequest"("studentId", "lecturerId")
    WHERE "status" IN ('pending', 'accepted');
