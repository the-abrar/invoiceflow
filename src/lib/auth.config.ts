// src/lib/auth.config.ts
// Edge-safe NextAuth config: no Prisma, no bcrypt imports.
// The Credentials provider is added in src/lib/auth.ts (Node runtime only).

import type { NextAuthConfig } from "next-auth";

export const authConfig = {
  pages: {
    signIn: "/login",
    signOut: "/login",
    error: "/login",
    newUser: "/register",
  },
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  callbacks: {
    authorized({ auth }: { auth: { user?: { id?: string } } | null }) {
      return !!auth;
    },
    jwt({ token, user }: { token: Record<string, unknown>; user?: { id?: string; email?: string; name?: string } }) {
      if (user) {
        token.sub = user.id;
        token.email = user.email;
        token.name = user.name;
      }
      return token;
    },
    session({ session, token }: { session: { user?: { id?: string; email?: string; name?: string } }; token: Record<string, unknown> }) {
      if (session.user) {
        session.user.id = token.sub as string;
        session.user.email = token.email as string;
        session.user.name = (token.name as string) ?? undefined;
      }
      return session;
    },
  },
} as Partial<NextAuthConfig>;
