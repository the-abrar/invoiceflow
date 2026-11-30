/*
  Warnings:

  - Added the required column `createdAt` to the `Invoice` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `Invoice` table without a default value. This is not possible if the table is not empty.
  - Added the required column `nextInvoiceNumber` to the `Organization` table without a default value. This is not possible if the table is not empty.
  - Added the required column `position` to the `InvoiceItem` table without a default value. This is not possible if the table is not empty.
*/
-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "nextInvoiceNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "InvoiceItem" ADD COLUMN     "position" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "Invoice_orgId_clientId_idx" ON "Invoice"("orgId", "clientId");

-- CreateIndex
CREATE INDEX "Invoice_orgId_dueDate_idx" ON "Invoice"("orgId", "dueDate");

-- CreateIndex
CREATE INDEX "InvoiceItem_invoiceId_idx" ON "InvoiceItem"("invoiceId");

-- AddCheckConstraint
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_quantity_gt_0" CHECK ("quantity" > 0);

-- AddCheckConstraint
ALTER TABLE "InvoiceItem" ADD CONSTRAINT "InvoiceItem_unitAmount_gte_0" CHECK ("unitAmount" >= 0);

-- AddCheckConstraint
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_vatBps_between_0_and_10000" CHECK ("vatBps" BETWEEN 0 AND 10000);

-- AddCheckConstraint
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_currency_in_gbp_usd_eur" CHECK ("currency" IN ('GBP', 'USD', 'EUR'));

-- AddCheckConstraint
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_number_gt_0" CHECK ("number" > 0);
