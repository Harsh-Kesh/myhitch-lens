-- Independent Article Exchange: standalone articles (own page, never in the monthly magazine).
-- Additive only: every existing article becomes format = 'magazine', so current behaviour is unchanged.

-- CreateEnum
CREATE TYPE "ArticleFormat" AS ENUM ('magazine', 'standalone');

-- AlterTable
ALTER TABLE "Article" ADD COLUMN "format" "ArticleFormat" NOT NULL DEFAULT 'magazine',
ADD COLUMN "template" TEXT,
ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en';

-- CreateIndex
CREATE INDEX "Article_format_status_publishedAt_idx" ON "Article"("format", "status", "publishedAt");
