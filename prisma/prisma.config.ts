// prisma/prisma.config.ts
// Prisma 7 client/migrate configuration. The datasource URL is read from the
// DATABASE_URL environment variable (loaded from .env by the runtime shell /
// Next.js, and exported for prisma CLI commands).
import { defineConfig } from "@prisma/config";

export default defineConfig({
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
