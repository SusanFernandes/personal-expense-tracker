import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Load .env.local first (local dev), then .env as a fallback.
config({ path: ".env.local" });
config();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Migrations need a direct (non-pooled) connection.
    // Neon on Vercel: DATABASE_URL_UNPOOLED. Supabase on Vercel: POSTGRES_URL_NON_POOLING.
    // Locally DATABASE_URL is enough.
    url:
      process.env.DATABASE_URL_UNPOOLED ||
      process.env.POSTGRES_URL_NON_POOLING ||
      process.env.DATABASE_URL ||
      process.env.POSTGRES_PRISMA_URL ||
      "",
  },
});
