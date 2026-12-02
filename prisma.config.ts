import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Load .env.local first (local dev), then .env as a fallback.
config({ path: ".env.local" });
config();

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // Migrations need a direct (non-pooled) connection. Neon on Vercel provides
    // DATABASE_URL_UNPOOLED; locally DATABASE_URL is enough.
    url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || "",
  },
});
