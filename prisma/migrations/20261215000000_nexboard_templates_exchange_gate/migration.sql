-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('live', 'retired');

-- AlterEnum
ALTER TYPE "ExchangeOpportunityStatus" ADD VALUE 'awaiting_approval';

-- AlterTable
ALTER TABLE "Article" ADD COLUMN     "templateVersion" INTEGER;

-- AlterTable
ALTER TABLE "ExchangeOpportunity" ADD COLUMN     "nexboardDecidedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ArticleTemplate" (
    "id" TEXT NOT NULL,
    "status" "TemplateStatus" NOT NULL DEFAULT 'live',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArticleTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArticleTemplateVersion" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "document" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArticleTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArticleTemplateVersion_templateId_version_key" ON "ArticleTemplateVersion"("templateId", "version");

-- AddForeignKey
ALTER TABLE "ArticleTemplateVersion" ADD CONSTRAINT "ArticleTemplateVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ArticleTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

