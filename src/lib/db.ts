import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

function createClient() {
  // Neon (Vercel Storage) provides DATABASE_URL; Supabase provides POSTGRES_PRISMA_URL / POSTGRES_URL.
  const connectionString =
    process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local (local) or Vercel env vars.");
  }
  // Neon/Supabase URLs say sslmode=require; pg treats that as verify-full but logs a
  // warning on every connection. Spelling it out keeps the same security, minus the noise.
  const adapter = new PrismaPg({
    connectionString: connectionString.replace(/sslmode=(require|prefer|verify-ca)\b/, "sslmode=verify-full"),
  });
  return new PrismaClient({ adapter });
}

// Reuse one client across hot reloads in dev and across invocations on Vercel.
export const prisma: PrismaClient = globalForPrisma.prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
