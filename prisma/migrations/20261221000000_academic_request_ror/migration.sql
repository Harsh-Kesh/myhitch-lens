-- Lens Academic requests pick their institution from ROR (ror.org); the ROR id is kept with the request.
-- AlterTable
ALTER TABLE "AcademicAccessRequest" ADD COLUMN     "rorId" TEXT;

-- CreateIndex
CREATE INDEX "AcademicAccessRequest_rorId_status_idx" ON "AcademicAccessRequest"("rorId", "status");
