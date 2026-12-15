import { Prisma, PrismaClient } from "@prisma/client";

/**
 * Prisma singleton.
 *
 * Next.js dev hot-reloads modules on every edit; a fresh PrismaClient per reload
 * would open a new pool each time and exhaust Supabase's connection limit. Cache
 * the instance on globalThis so reloads reuse it (standard Next.js + Prisma pattern).
 *
 * The schema belongs to hris-service (Laravel migrations). This app only reads and
 * writes rows — never run `prisma migrate` here.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * A table name qualified with this app's schema, for `$queryRaw`.
 *
 * Prisma's own queries always write `"hris_service"."table"`, but a raw query is sent as
 * typed. Through the Supabase pooler in transaction mode (port 6543) the `search_path`
 * from `?schema=` is not guaranteed on whichever server connection runs the query, so an
 * unqualified `FROM checkinout` failed at random — 3,000+ "relation does not exist"
 * errors a day, each one a history or attendance screen that did not load.
 */
const SCHEMA = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? "").searchParams.get("schema") || "public";
  } catch {
    return "public";
  }
})();

export const table = (name: string) => Prisma.raw(`"${SCHEMA.replace(/"/g, "")}"."${name.replace(/"/g, "")}"`);
