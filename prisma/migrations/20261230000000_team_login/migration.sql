-- Company team members: their own Lens password (set from an emailed one-time link) and the pages the owner lets them use.

-- What each member may use. Existing members keep exactly what they had: authors write, editors review and edit the
-- magazine page, and everyone saw the team analytics.
ALTER TABLE "OrgMembership"
  ADD COLUMN "canWrite" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "canMagazine" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "canAnalytics" BOOLEAN NOT NULL DEFAULT false;

UPDATE "OrgMembership" SET
  "canWrite" = ("orgRole" = 'author' OR "isAdmin"),
  "canReview" = ("orgRole" = 'editor' OR "isAdmin"),
  "canMagazine" = ("orgRole" IN ('editor', 'owner') OR "isAdmin"),
  "canAnalytics" = true;

ALTER TABLE "OrgInvite"
  ADD COLUMN "canWrite" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "canReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "canMagazine" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "canAnalytics" BOOLEAN NOT NULL DEFAULT false;

UPDATE "OrgInvite" SET
  "canWrite" = ("orgRole" = 'author'),
  "canReview" = ("orgRole" = 'editor'),
  "canMagazine" = ("orgRole" = 'editor'),
  "canAnalytics" = true;

CREATE TYPE "TeamTokenPurpose" AS ENUM ('setup', 'reset');

CREATE TABLE "TeamLoginToken" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "purpose" "TeamTokenPurpose" NOT NULL,
    "inviteId" TEXT,
    "userId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamLoginToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeamLoginToken_tokenHash_key" ON "TeamLoginToken"("tokenHash");
CREATE INDEX "TeamLoginToken_inviteId_idx" ON "TeamLoginToken"("inviteId");
CREATE INDEX "TeamLoginToken_userId_idx" ON "TeamLoginToken"("userId");

ALTER TABLE "TeamLoginToken" ADD CONSTRAINT "TeamLoginToken_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "OrgInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TeamLoginToken" ADD CONSTRAINT "TeamLoginToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TeamLoginAttempt" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamLoginAttempt_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TeamLoginAttempt_email_createdAt_idx" ON "TeamLoginAttempt"("email", "createdAt");
