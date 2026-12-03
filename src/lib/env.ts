// src/lib/env.ts
// Validates required server environment variables at startup.
// Never prints values; only reports which variables are missing.

import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid database URL"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  AUTH_URL: z.string().url().optional().default("http://localhost:3000"),
  AUTH_TRUST_HOST: z.string().optional().default("true"),
  DIRECT_URL: z.string().url().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional().default('InvoiceFlow <onboarding@resend.dev>'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_PRO_PRICE_ID: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  TEST_DATABASE_URL: z.string().optional(),
  TEST_DIRECT_URL: z.string().optional(),
  DEMO_ENABLED: z.string().optional().default("false"),
  DEMO_MAX_ACTIVE: z.string().optional().default("30"),
  DEMO_TTL_HOURS: z.string().optional().default("24"),
});

type Env = z.infer<typeof envSchema>;

let env: Env;

export function getEnv(): Env {
  if (env) return env;
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = Object.keys(parsed.error.flatten().fieldErrors);
    throw new Error(
      `Missing or invalid required environment variables: ${missing.join(", ")}. ` +
        "Check .env.example for the full list. Do not print secret values."
    );
  }
  env = parsed.data;
  return env;
}

export const requiredEnv = getEnv();

export { type Env };
