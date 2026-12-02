/*
  Day 10: usage counter for the Free plan invoice limit.
  - New table UsageCounter: org-scoped invoice counter, unique per org + UTC
    month period (e.g. "2026-12").
  - Backfill: seed one counter per org for the current UTC month with the count
    of that org's existing invoices created this month, so already-created
    invoices count toward the limit. Idempotent (ON CONFLICT DO NOTHING).
  - DB CHECK: invoicesCreated >= 0.
*/

-- CreateTable
CREATE TABLE "UsageCounter" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "invoicesCreated" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsageCounter_pkey" PRIMARY KEY ("id")
);

-- AddCheckConstraint
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_invoicesCreated_gte_0" CHECK ("invoicesCreated" >= 0);

-- AddForeignKey
ALTER TABLE "UsageCounter" ADD CONSTRAINT "UsageCounter_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE UNIQUE INDEX "UsageCounter_orgId_period_key" ON "UsageCounter"("orgId", "period");

-- CreateIndex
CREATE INDEX "UsageCounter_orgId_idx" ON "UsageCounter"("orgId");

-- Backfill: seed one counter per org for the current UTC month with the count
-- of that org's existing invoices created this month. Idempotent.
INSERT INTO "UsageCounter" ("id", "orgId", "period", "invoicesCreated", "createdAt", "updatedAt")
SELECT
    gen_random_uuid()::text,
    o."id",
    to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM'),
    COALESCE(inv.invoice_count, 0),
    now(),
    now()
FROM "Organization" o
LEFT JOIN (
    SELECT "orgId", count(*) AS invoice_count
    FROM "Invoice"
    WHERE "createdAt" >= date_trunc('month', now() AT TIME ZONE 'UTC')
      AND "createdAt" < (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month')
    GROUP BY "orgId"
) inv ON inv."orgId" = o."id"
ON CONFLICT ("orgId", "period") DO NOTHING;
