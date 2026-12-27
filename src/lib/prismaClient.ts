import { PrismaPg } from "@prisma/adapter-pg";
import type { PoolConfig } from "pg";
import { PrismaClient } from "@/generated/prisma/client";

/**
 * Builds a PrismaClient. Prisma 7 talks to Postgres through the `pg` driver (an adapter) instead of its own engine,
 * so the pool and TLS settings are ours to set. Shared by the app (src/lib/prisma.ts), the seed and the scripts.
 */
export function createPrismaClient(options: { url?: string; log?: ("warn" | "error")[] } = {}): PrismaClient {
  const url = options.url ?? process.env.DATABASE_URL;
  // No URL (e.g. a build without database variables): like Prisma 6, nothing fails until the first query.
  const config = url ? poolConfig(url, process.env.DATABASE_CA_CERT) : { connectionTimeoutMillis: 10_000 };
  return new PrismaClient({ adapter: new PrismaPg(config), log: options.log ?? ["error"] });
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "db"]);

function isLocalHost(host: string): boolean {
  return LOCAL_HOSTS.has(host) || host.endsWith(".localhost");
}

const POOLER_CONNECTIONS = 80;
const POOLER_IDLE_MS = 5 * 60_000;

/**
 * Pool settings for a connection URL.
 * - TLS, keeping what the same URL meant under Prisma 6:
 *   - an `sslmode` in the URL keeps its usual (libpq) meaning: `require` encrypts without checking the certificate.
 *     Plain pg would read `require` as a full certificate check, which fails against Supabase's own CA.
 *   - no `sslmode`: hosted databases get TLS that is encrypted but does not check the certificate (Supabase's
 *     certificate isn't from a public CA). Set DATABASE_CA_CERT to the CA in PEM form (Supabase: Database
 *     settings > SSL) to check it as well. The local Docker database has no TLS, so none is used there.
 *   - an `ssl` parameter is left to pg as written.
 * - Size: hosted databases are reached through Supabase's transaction pooler, which shares its few real connections
 *   between many clients, so Lens may hold more than pg's default of 10. Each trip to the database takes far longer than
 *   the query itself, and 10 at a time made people queue for a connection.
 * - Keeping them: pg closes a connection after 10 s without use, and opening one again costs several trips.
 * - Waiting: give up after 10 s instead of waiting forever for a connection (pg's default), like Prisma 6 did.
 */
export function poolConfig(url: string, caCert?: string): PoolConfig {
  const base: PoolConfig = { connectionString: url, connectionTimeoutMillis: 10_000 };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return base;
  }
  if (parsed.port === "6543") Object.assign(base, { max: POOLER_CONNECTIONS, idleTimeoutMillis: POOLER_IDLE_MS, keepAlive: true });
  const params = parsed.searchParams;
  if (params.has("ssl")) return base;
  if (params.has("sslmode")) {
    if (params.has("uselibpqcompat")) return base;
    // Appended as text (not re-serialised) so the rest of the URL, password included, stays byte for byte.
    return { ...base, connectionString: `${url}${url.includes("?") ? "&" : "?"}uselibpqcompat=true` };
  }
  if (isLocalHost(parsed.hostname)) return base;
  // A PEM pasted on one line with literal "\n"s (common in env settings) is turned back into lines.
  const ca = caCert?.replace(/\\n/g, "\n").trim();
  return { ...base, ssl: ca ? { ca, rejectUnauthorized: true } : { rejectUnauthorized: false } };
}
