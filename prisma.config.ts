import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma 7 no longer reads .env by itself. Load it when there is one (local work); on Railway the variables are
// already in the environment, and a variable already set always wins over the file.
if (existsSync(".env")) process.loadEnvFile(".env");

/**
 * Prisma CLI settings (migrate, db seed, studio). Migrations go over the direct connection (DIRECT_URL); the app
 * itself connects through the pooler (DATABASE_URL, see src/lib/prismaClient.ts). `prisma generate` needs no
 * database, so a missing URL is not an error here: commands that do need one say so when they run.
 */
const url = process.env.DIRECT_URL || process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    // Only runs on `npm run db:seed` (Prisma 7 no longer seeds after migrate dev/reset). The seed refuses hosted
    // databases unless ALLOW_DEMO_SEED=true.
    seed: "tsx prisma/seed.ts",
  },
  ...(url ? { datasource: { url } } : {}),
});
