/*
  Day 11: Stripe webhooks - keep Organization.plan in sync with Stripe.
  - New table StripeEvent: idempotency audit log of every received Stripe event.
    `orgId` is a plain column with NO foreign key so audit rows survive org
    deletion. Platform-level table: written only by the webhook handler, NOT
    tenantDb-scoped.
  - Organization: planEventAt, stripeSubscriptionStatus, currentPeriodEnd,
    cancelAtPeriodEnd track the last verified subscription event.
*/

-- CreateEnum
CREATE TYPE "StripeEventOutcome" AS ENUM ('PROCESSED', 'IGNORED');

-- CreateTable
CREATE TABLE "StripeEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "orgId" TEXT,
    "outcome" "StripeEventOutcome" NOT NULL,
    "reason" TEXT,
    "eventCreatedAt" TIMESTAMP(3) NOT NULL,
    "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StripeEvent_orgId_idx" ON "StripeEvent"("orgId");

-- CreateIndex
CREATE INDEX "StripeEvent_processedAt_idx" ON "StripeEvent"("processedAt");

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN "planEventAt" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN "stripeSubscriptionStatus" TEXT;
ALTER TABLE "Organization" ADD COLUMN "currentPeriodEnd" TIMESTAMP(3);
ALTER TABLE "Organization" ADD COLUMN "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false;
