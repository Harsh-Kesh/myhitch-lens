-- CreateEnum
CREATE TYPE "AcademicRequestStatus" AS ENUM ('pending', 'approved', 'rejected');

-- CreateTable
CREATE TABLE "AcademicAccessRequest" (
    "id" TEXT NOT NULL,
    "institutionName" TEXT NOT NULL,
    "institutionType" TEXT NOT NULL,
    "website" TEXT NOT NULL,
    "emailDomain" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "department" TEXT,
    "contactName" TEXT NOT NULL,
    "contactRole" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT,
    "academicStaff" INTEGER,
    "students" INTEGER,
    "uses" TEXT[],
    "message" TEXT,
    "status" "AcademicRequestStatus" NOT NULL DEFAULT 'pending',
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "requestedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AcademicAccessRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcademicAccessRequest_status_createdAt_idx" ON "AcademicAccessRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AcademicAccessRequest_emailDomain_status_idx" ON "AcademicAccessRequest"("emailDomain", "status");

-- CreateIndex
CREATE INDEX "AcademicAccessRequest_requestedById_idx" ON "AcademicAccessRequest"("requestedById");

-- AddForeignKey
ALTER TABLE "AcademicAccessRequest" ADD CONSTRAINT "AcademicAccessRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
