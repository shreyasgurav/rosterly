import { PrismaClient } from "@prisma/client";

/** One Prisma client per server process (hot reload in dev would otherwise open a new pool each time). */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/** Postgres DATE <-> engine "YYYY-MM-DD". UTC on both sides, so IST never shifts a day. */
export const toDbDate = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);
