/*
  Day 12: public invoice & online payments.
  - Invoice.publicId: backfill every existing invoice with a high-entropy
    capability URL token (64 hex chars, ~256-bit). Lookup validates format
    before touching the DB. Change the column default to a DB-side expression
    of the same kind so raw inserts and seed scripts keep working.
  - Invoice.stripePaymentIntentId: plain nullable column for reconciliation
    (set once from the verified checkout.session.completed webhook).
  - InvoiceEventType: add LINK_ROTATED (written only by rotatePublicLinkAction,
    meta carries no link value).
*/

-- Add LINK_ROTATED to the InvoiceEventType enum (appended last, safe for Postgres).
ALTER TYPE "InvoiceEventType" ADD VALUE 'LINK_ROTATED';

-- Add stripePaymentIntentId (plain column, informational, never trusted for payment decisions).
ALTER TABLE "Invoice" ADD COLUMN "stripePaymentIntentId" TEXT;

-- Backfill every existing invoice with a high-entropy publicId (64 hex chars).
UPDATE "Invoice"
SET "publicId" = replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');

-- Change the publicId default to a DB-side expression of the same kind.
ALTER TABLE "Invoice" ALTER COLUMN "publicId" SET DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
