import type { PrismaClient } from "@/generated/prisma/client";
import { createPrismaClient } from "@/lib/prismaClient";

/**
 * Single shared PrismaClient. In dev, Next.js hot-reload would otherwise create
 * a new client on every reload and exhaust the connection pool, so we cache it
 * on `globalThis`.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  createPrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
