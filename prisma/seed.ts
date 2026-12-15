/**
 * Seeds the canonical 11 categories from the single source of truth
 * (`src/data/categories.ts`). Run with:  npm run db:seed
 */
import { existsSync } from "node:fs";
import type { UserRole } from "../src/generated/prisma/client";
import { createPrismaClient } from "../src/lib/prismaClient";
import bcrypt from "bcryptjs";
import { CATEGORIES } from "../src/data/categories";
import { defaultArticles, defaultQueue } from "../src/data/defaults";

// Prisma 7 no longer reads .env by itself; a variable already set wins over the file.
if (existsSync(".env")) process.loadEnvFile(".env");
const prisma = createPrismaClient();

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);

const usernameFrom = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Ensure a user row exists for an article author, return its id.
 *  Reuses an existing account with the same display name (e.g. the demo
 *  `sarah_chen`) so we never create duplicate author identities. */
async function ensureAuthor(displayName: string): Promise<string> {
  const byName = await prisma.user.findFirst({ where: { displayName } });
  if (byName) return byName.id;

  const username = usernameFrom(displayName);
  const user = await prisma.user.upsert({
    where: { username },
    update: {},
    create: {
      username,
      email: `${username}@lens.demo`,
      role: "author",
      displayName,
      profile: { create: {} },
      wallet: { create: {} },
      rank: { create: {} },
    },
  });
  return user.id;
}

/** Demo accounts so the platform is usable immediately (real, hashed passwords). */
const DEMO_USERS: {
  username: string;
  email: string;
  password: string;
  role: UserRole;
  displayName: string;
}[] = [
  { username: "markus_green", email: "markus@lens.demo", password: "password99", role: "reader", displayName: "Markus Green" },
  { username: "sarah_chen", email: "sarah@lens.demo", password: "password123", role: "author", displayName: "Dr. Sarah Chen" },
  { username: "editor_vance", email: "vance@lens.demo", password: "boss_editor", role: "editor", displayName: "Chief Editor Vance" },
  { username: "admin_reyes", email: "reyes@lens.demo", password: "platform_admin1", role: "admin", displayName: "Admin Reyes" },
];

/**
 * The seed makes demo editor and admin accounts with known passwords, sample articles and ledger rows: for a local
 * database only. Anything else (a Supabase or Railway database) is refused unless ALLOW_DEMO_SEED=true is set for the run.
 */
function refuseHostedDatabase() {
  const url = process.env.DATABASE_URL ?? "";
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    host = "";
  }
  const local = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "db" || host.endsWith(".localhost");
  if (!local && process.env.ALLOW_DEMO_SEED !== "true") {
    console.error(`Refusing to seed demo accounts and sample data into ${host || "an unknown database"}. Seed a local database, or set ALLOW_DEMO_SEED=true for this run if you really mean it.`);
    process.exit(1);
  }
}

async function main() {
  refuseHostedDatabase();
  for (const category of CATEGORIES) {
    await prisma.category.upsert({
      where: { slug: category.slug },
      update: { name: category.name, desc: category.desc },
      create: { name: category.name, slug: category.slug, desc: category.desc },
    });
  }
  console.log(`Seeded ${CATEGORIES.length} categories.`);

  for (const demo of DEMO_USERS) {
    const passwordHash = await bcrypt.hash(demo.password, 10);
    await prisma.user.upsert({
      where: { username: demo.username },
      update: {},
      create: {
        username: demo.username,
        email: demo.email,
        passwordHash,
        role: demo.role,
        displayName: demo.displayName,
        profile: { create: {} },
        wallet: { create: {} },
        rank: { create: demo.role === "author" ? { tier: "gold", points: 4200 } : {} },
      },
    });
  }
  console.log(`Seeded ${DEMO_USERS.length} demo users.`);

  // Retrofit real login credentials onto Dr. Elena Rostova — she otherwise
  // only exists as an article-attribution identity (created password-less by
  // `ensureAuthor` below, from her byline on the defaultArticles seed data).
  // Uses an explicit `update` (unlike the DEMO_USERS loop's no-op `update: {}`)
  // so this retrofits a passwordHash onto her existing row even on a database
  // that was already seeded before this account was login-capable.
  const elenaPasswordHash = await bcrypt.hash("password456", 10);
  await prisma.user.upsert({
    where: { username: "dr_elena_rostova" },
    update: { email: "elena@lens.demo", passwordHash: elenaPasswordHash, role: "author" },
    create: {
      username: "dr_elena_rostova",
      email: "elena@lens.demo",
      passwordHash: elenaPasswordHash,
      role: "author",
      displayName: "Dr. Elena Rostova",
      profile: { create: {} },
      wallet: { create: {} },
      rank: { create: {} },
    },
  });
  console.log("Seeded login credentials for dr_elena_rostova.");

  // --- Articles (same art-N ids as the localStorage defaults) ---
  const categoryBySlug = new Map(
    (await prisma.category.findMany()).map((c) => [c.slug, c.id]),
  );

  for (const article of defaultArticles) {
    const authorId = await ensureAuthor(article.author);
    const categoryId = categoryBySlug.get(slugify(article.category));
    if (!categoryId) {
      console.warn(`  skipped ${article.id}: unknown category ${article.category}`);
      continue;
    }
    const words = article.content.trim().split(/\s+/).length;
    const readTimeMin = parseInt(article.readTime, 10) || Math.max(1, Math.ceil(words / 150));
    await prisma.article.upsert({
      where: { id: article.id },
      update: { aiScores: { readTimeMin } },
      create: {
        id: article.id,
        slug: slugify(article.title),
        title: article.title,
        summary: article.summary,
        content: article.content,
        contentType: article.type,
        status: "published",
        lane: "public",
        verified: article.verified,
        authorId,
        categoryId,
        likesCount: article.likes,
        viewsCount: article.likes * 12,
        aiScores: { readTimeMin },
        publishedAt: new Date(`${article.date}T09:00:00Z`),
      },
    });
  }
  console.log(`Seeded ${defaultArticles.length} articles.`);

  // --- Editorial queue submissions (status = in_review, same rev-N ids) ---
  const fallbackCategoryId = categoryBySlug.get("research")!;
  for (const item of defaultQueue) {
    const authorId = await ensureAuthor(item.author);
    const categoryId = categoryBySlug.get(slugify(item.category)) ?? fallbackCategoryId;
    const words = item.content.trim().split(/\s+/).length;
    await prisma.article.upsert({
      where: { id: item.id },
      update: {},
      create: {
        id: item.id,
        slug: slugify(item.title),
        title: item.title,
        summary: `${item.content.slice(0, 140)}…`,
        content: item.content,
        contentType: item.type,
        status: "in_review",
        lane: "public",
        authorId,
        categoryId,
        aiScores: {
          readTimeMin: Math.max(1, Math.ceil(words / 150)),
          aiScore: item.aiScore,
          plagiarism: item.plagiarism,
          readability: item.readability,
          sentiment: item.sentiment,
        },
      },
    });
  }
  console.log(`Seeded ${defaultQueue.length} review-queue submissions.`);

  // --- Reader demo data: bookmarks, follows, notifications for markus_green ---
  const markus = await prisma.user.findUnique({ where: { username: "markus_green" } });
  const sarah = await prisma.user.findUnique({ where: { username: "sarah_chen" } });
  const elena = await prisma.user.findUnique({ where: { username: "dr_elena_rostova" } });

  if (markus) {
    for (const articleId of ["art-1", "art-2"]) {
      await prisma.bookmark.upsert({
        where: { userId_articleId: { userId: markus.id, articleId } },
        update: {},
        create: { userId: markus.id, articleId },
      });
    }
    for (const author of [sarah, elena]) {
      if (!author) continue;
      await prisma.follow.upsert({
        where: { followerId_followingId: { followerId: markus.id, followingId: author.id } },
        update: {},
        create: { followerId: markus.id, followingId: author.id },
      });
    }
    if ((await prisma.notification.count({ where: { userId: markus.id } })) === 0) {
      await prisma.notification.createMany({
        data: [
          { userId: markus.id, type: "publish", text: "Dr. Sarah Chen published a new research paper in 'AI'." },
          { userId: markus.id, type: "system", text: "Vetting Board: Contributor rank recalculation complete." },
          { userId: markus.id, type: "system", text: "Welcome to MYHitch Lens! Connect your Mart profile to sync link references." },
        ],
      });
    }
    console.log("Seeded reader demo data (bookmarks, follows, notifications).");
  }

  // --- Tags ---
  const SEED_TAGS = [
    "artificial intelligence", "machine learning", "deep learning", "nlp",
    "supply chain", "logistics", "warehousing", "fleet management",
    "blockchain", "cybersecurity", "cloud computing", "iot",
    "fintech", "investment", "cryptocurrency",
    "telemedicine", "biotech", "clinical research",
    "e-learning", "academic", "remote work",
    "aviation", "sustainable aviation", "tourism",
    "startup", "leadership", "marketing", "strategy",
    "data science", "computer vision", "robotics",
  ];
  for (const name of SEED_TAGS) {
    await prisma.tag.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }
  console.log(`Seeded ${SEED_TAGS.length} tags.`);

  // --- Revenue / wallet demo data for sarah_chen ---
  if (sarah) {
    const existingLedger = await prisma.revenueLedger.count({ where: { userId: sarah.id } });
    if (existingLedger === 0) {
      await prisma.revenueLedger.createMany({
        data: [
          { userId: sarah.id, articleId: "art-1", type: "subscription", gross: "620.00", feeApplied: "0.00", net: "620.00" },
          { userId: sarah.id, articleId: "art-2", type: "subscription", gross: "1222.10", feeApplied: "0.00", net: "1222.10" },
          { userId: sarah.id, articleId: "art-1", type: "ad_share", gross: "142.40", feeApplied: "57.00", net: "85.40" },
          { userId: sarah.id, articleId: "art-2", type: "ad_share", gross: "162.00", feeApplied: "65.00", net: "97.00" },
          { userId: sarah.id, articleId: "art-1", type: "donation", gross: "46.00", feeApplied: "2.30", net: "43.70" },
          { userId: sarah.id, articleId: "art-2", type: "donation", gross: "76.00", feeApplied: "3.80", net: "72.20" },
        ],
      });
      console.log("Seeded 6 RevenueLedger entries for sarah_chen.");
    }

    await prisma.wallet.upsert({
      where: { userId: sarah.id },
      update: { balance: "2140.40" },
      create: { userId: sarah.id, balance: "2140.40" },
    });

    await prisma.contributorRank.upsert({
      where: { userId: sarah.id },
      update: { tier: "gold", points: 4200 },
      create: { userId: sarah.id, tier: "gold", points: 4200 },
    });
    console.log("Seeded wallet + rank for sarah_chen.");
  }

  // --- Demo payout scenario for dr_elena_rostova: a real reader donation on
  // her real published article (art-4), so the wallet balance is provably
  // sum(ledger.net) rather than an arbitrary number — and no stripeConnectId
  // / Payout rows are seeded, so her payouts page demos the real first-time
  // "Connect your Stripe account" onboarding flow, not an already-connected one.
  if (elena && markus) {
    const existingElenaLedger = await prisma.revenueLedger.count({ where: { userId: elena.id, type: "donation" } });
    if (existingElenaLedger === 0) {
      await prisma.revenueLedger.create({
        data: {
          userId: elena.id,
          articleId: "art-4",
          type: "donation",
          gross: "250.00",
          feeApplied: "12.50", // 5% donation fee, per PLATFORM_FEES.donation
          net: "237.50",
          meta: { donorId: markus.id, demoSeed: true },
        },
      });
      await prisma.wallet.upsert({
        where: { userId: elena.id },
        update: { balance: "237.50" },
        create: { userId: elena.id, balance: "237.50" },
      });
      await prisma.notification.create({
        data: {
          userId: elena.id,
          type: "donation",
          text: 'Markus Green sent $250.00 to support "Sustainable Flight Operations: Reimagining Jet Fuel Alternatives".',
        },
      });
      console.log("Seeded a demo donation + wallet balance for dr_elena_rostova.");
    }
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
