-- Migration: 20261203000000_demo_workspaces
-- Adds demo workspace flags to User and Organization with supporting indexes.
-- Demo orgs/users expire after demoExpiresAt and are purged opportunistically.
-- Never touches non-demo rows.

-- ==== User ====
ALTER TABLE "public"."User" ADD COLUMN "isDemo" boolean NOT NULL DEFAULT false;
CREATE INDEX "public"."User_isDemo_idx" ON "public"."User"("isDemo");

-- ==== Organization ====
ALTER TABLE "public"."Organization" ADD COLUMN "isDemo" boolean NOT NULL DEFAULT false;
ALTER TABLE "public"."Organization" ADD COLUMN "demoExpiresAt" timestamp(3);
CREATE INDEX "public"."Organization_isDemo_demoExpiresAt_idx" ON "public"."Organization"("isDemo", "demoExpiresAt");
