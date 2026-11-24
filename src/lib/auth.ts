// src/lib/auth.ts
// Full NextAuth config: spreads edge-safe auth.config, adds Credentials provider.
// Runs on Node runtime (Prisma + bcrypt).
// db and bcryptjs are lazy-loaded inside authorize() so the module is safe
// to import from the Edge runtime (middleware).

import NextAuth from "next-auth";
import type { NextAuthConfig } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { loginSchema, type LoginInput } from "@/lib/validators";
import { authConfig } from "./auth.config";

// Env validation is available via getEnv() from "@/lib/env". Call it at app
// startup if you want to fail fast on missing required server env vars.
// It is intentionally NOT called here at module level to avoid breaking
// Next.js build when env vars are not yet available.

// Dummy hash used for timing-attack protection when the user does not exist.
// This ensures bcrypt.compare runs in both branches (user found / not found).
const DUMMY_HASH = "$2a$12$invalidhashfortimingattackprotection000000000000";

export const authOptions: NextAuthConfig = {
  ...authConfig,
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials: Record<string, unknown> | undefined) {
        if (!credentials) {
          return null;
        }

        const parsed = loginSchema.safeParse({
          email: credentials.email,
          password: credentials.password,
        });

        if (!parsed.success) {
          return null;
        }

        const { email, password }: LoginInput = parsed.data;

        // Lazy-load db and bcryptjs to avoid loading Prisma/pg in Edge runtime
        const { db } = await import("@/lib/db");
        const bcryptModule = await import("bcryptjs");
        const bcrypt = bcryptModule.default;

        const user = await db.user.findUnique({
          where: { email },
          select: { id: true, email: true, name: true, passwordHash: true },
        });

        if (!user) {
          await bcrypt.compare(password, DUMMY_HASH);
          return null;
        }

        const isValid = await bcrypt.compare(password, user.passwordHash);

        if (!isValid) {
          return null;
        }

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
};

const nextAuth = NextAuth(authOptions);

export const auth = nextAuth.auth;
export const signIn = nextAuth.signIn;
export const signOut = nextAuth.signOut;
export const { handlers } = nextAuth;
