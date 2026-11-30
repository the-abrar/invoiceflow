/*
  Warnings:

  - Added optional columns to the Organization table.

*/
-- AlterTable
ALTER TABLE "Organization" ADD COLUMN IF NOT EXISTS "legalName" TEXT,
ADD COLUMN IF NOT EXISTS "address" TEXT,
ADD COLUMN IF NOT EXISTS "vatNumber" TEXT,
ADD COLUMN IF NOT EXISTS "contactEmail" TEXT,
ADD COLUMN IF NOT EXISTS "phone" TEXT;
