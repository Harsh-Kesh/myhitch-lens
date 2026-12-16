-- Indexes for columns Lens filters and joins on often, and foreign keys that had none (P1 audit).
-- IF NOT EXISTS: safe to re-run. All small tables today, so the brief write lock is fine.
CREATE INDEX IF NOT EXISTS "Follow_followingId_idx" ON "Follow"("followingId");
CREATE INDEX IF NOT EXISTS "Article_ownerId_idx" ON "Article"("ownerId");
CREATE INDEX IF NOT EXISTS "Revision_articleId_idx" ON "Revision"("articleId");
CREATE INDEX IF NOT EXISTS "MediaAsset_articleId_idx" ON "MediaAsset"("articleId");
CREATE INDEX IF NOT EXISTS "Review_articleId_idx" ON "Review"("articleId");
CREATE INDEX IF NOT EXISTS "Listing_articleId_idx" ON "Listing"("articleId");
CREATE INDEX IF NOT EXISTS "BrandingPlacement_articleId_idx" ON "BrandingPlacement"("articleId");
CREATE INDEX IF NOT EXISTS "EmbedInstance_articleId_idx" ON "EmbedInstance"("articleId");
CREATE INDEX IF NOT EXISTS "Bid_bidderId_idx" ON "Bid"("bidderId");
CREATE INDEX IF NOT EXISTS "DisputeTicket_userId_idx" ON "DisputeTicket"("userId");
CREATE INDEX IF NOT EXISTS "ExchangeOpportunity_authorId_idx" ON "ExchangeOpportunity"("authorId");
CREATE INDEX IF NOT EXISTS "StudentEventEntry_userId_idx" ON "StudentEventEntry"("userId");
CREATE INDEX IF NOT EXISTS "SupervisionMessage_authorId_idx" ON "SupervisionMessage"("authorId");
CREATE INDEX IF NOT EXISTS "ModerationFlag_targetType_targetId_resolved_idx" ON "ModerationFlag"("targetType", "targetId", "resolved");
