-- CreateEnum
CREATE TYPE "ProviderKind" AS ENUM ('VIDEO', 'IMAGE', 'VOICE', 'MUSIC', 'LLM');

-- CreateEnum
CREATE TYPE "ProviderStatus" AS ENUM ('NOT_INTEGRATED', 'TESTING', 'ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "CommercialUse" AS ENUM ('UNKNOWN', 'ALLOWED', 'RESTRICTED', 'PROHIBITED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "suspendedReason" VARCHAR(500);

-- CreateTable
CREATE TABLE "AIProvider" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "kind" "ProviderKind" NOT NULL,
    "website" VARCHAR(300),
    "docsUrl" VARCHAR(300),
    "termsUrl" VARCHAR(300),
    "status" "ProviderStatus" NOT NULL DEFAULT 'NOT_INTEGRATED',
    "commercialUse" "CommercialUse" NOT NULL DEFAULT 'UNKNOWN',
    "dataRetention" VARCHAR(1000),
    "pricingNotes" VARCHAR(2000),
    "regions" VARCHAR(500),
    "notes" VARCHAR(4000),
    "apiKeyEnc" TEXT,
    "apiKeyLast4" VARCHAR(4),
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIModel" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "capabilities" TEXT[],
    "styles" TEXT[],
    "maxDurationSec" INTEGER,
    "resolutions" TEXT[],
    "aspectRatios" TEXT[],
    "creditCost" INTEGER,
    "costUnit" VARCHAR(30),
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIModel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AIProvider_key_key" ON "AIProvider"("key");

-- CreateIndex
CREATE INDEX "AIProvider_kind_status_idx" ON "AIProvider"("kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AIModel_providerId_key_key" ON "AIModel"("providerId", "key");

-- Business rules (defence in depth; also enforced in src/server/admin/providers.ts)
ALTER TABLE "AIProvider" ADD CONSTRAINT "AIProvider_approval_requires_commercial_use"
  CHECK (NOT "approved" OR "commercialUse" = 'ALLOWED');
ALTER TABLE "AIModel" ADD CONSTRAINT "AIModel_credit_cost_non_negative"
  CHECK ("creditCost" IS NULL OR "creditCost" >= 0);

-- AddForeignKey
ALTER TABLE "AIModel" ADD CONSTRAINT "AIModel_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "AIProvider"("id") ON DELETE CASCADE ON UPDATE CASCADE;
