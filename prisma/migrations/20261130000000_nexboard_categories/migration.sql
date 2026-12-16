-- Categories MYHitch NexBoard adds (NexBoard plan 13zq, Writer intelligence): the keywords that file articles under them by their tags.
-- A table of its own, nothing changed in "Category", so code deployed before this runs keeps working.
-- CreateTable
CREATE TABLE "NexboardCategory" (
    "categoryId" TEXT NOT NULL,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NexboardCategory_pkey" PRIMARY KEY ("categoryId")
);

-- AddForeignKey
ALTER TABLE "NexboardCategory" ADD CONSTRAINT "NexboardCategory_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
