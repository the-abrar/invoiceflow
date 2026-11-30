/*
  Day 8: invoice status lifecycle + event log.
  - Invoice: sentAt, lastEmailedAt, emailCount, paymentNote (max 300)
  - New table InvoiceEvent with org-scoped index
  - CHECK: Invoice.emailCount >= 0
*/

-- CreateEnum
CREATE TYPE "InvoiceEventType" AS ENUM ('CREATED', 'SENT', 'EMAIL_SENT', 'EMAIL_FAILED', 'PAID', 'REVERTED');

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "lastEmailedAt" TIMESTAMP(3),
ADD COLUMN     "emailCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paymentNote" VARCHAR(300);

-- AddCheckConstraint
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_emailCount_gte_0" CHECK ("emailCount" >= 0);

-- CreateTable
CREATE TABLE "InvoiceEvent" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "type" "InvoiceEventType" NOT NULL,
    "actorUserId" TEXT,
    "meta" JSON,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceEvent_orgId_invoiceId_createdAt_idx" ON "InvoiceEvent"("orgId", "invoiceId", "createdAt");

-- AddForeignKey
ALTER TABLE "InvoiceEvent" ADD CONSTRAINT "InvoiceEvent_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceEvent" ADD CONSTRAINT "InvoiceEvent_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
