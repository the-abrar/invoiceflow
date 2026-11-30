/*
  Warnings:

  - Added optional columns to the Organization table.

*/
-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "address" TEXT,
ADD COLUMN     "vatNumber" TEXT,
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "phone" TEXT;
