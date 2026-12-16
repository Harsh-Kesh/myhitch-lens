-- AlterTable
ALTER TABLE "Institution" ADD COLUMN     "studentsJoinNeedApproval" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "InstitutionMember" ADD COLUMN     "pendingApproval" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "studentOnboardedAt" TIMESTAMP(3),
ADD COLUMN     "studyLevel" TEXT;

