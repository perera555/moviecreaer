-- CreateEnum
CREATE TYPE "CreditReason" AS ENUM ('PURCHASE', 'GRANT', 'ADJUSTMENT', 'GENERATION', 'REFUND');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED');

-- AlterTable
ALTER TABLE "GenerationJob" ADD COLUMN     "creditsCharged" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "creditBalance" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "CreditLedger" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "delta" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "reason" "CreditReason" NOT NULL,
    "note" VARCHAR(300),
    "jobId" TEXT,
    "orderId" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditPack" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "credits" INTEGER NOT NULL,
    "prices" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditPack_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditOrder" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "packId" TEXT,
    "credits" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'PENDING',
    "gateway" VARCHAR(40) NOT NULL,
    "gatewayRef" VARCHAR(200),
    "testMode" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "CreditOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CreditLedger_userId_createdAt_idx" ON "CreditLedger"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "CreditLedger_jobId_idx" ON "CreditLedger"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditOrder_gatewayRef_key" ON "CreditOrder"("gatewayRef");

-- CreateIndex
CREATE INDEX "CreditOrder_userId_createdAt_idx" ON "CreditOrder"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "CreditLedger" ADD CONSTRAINT "CreditLedger_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditLedger" ADD CONSTRAINT "CreditLedger_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditOrder" ADD CONSTRAINT "CreditOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditOrder" ADD CONSTRAINT "CreditOrder_packId_fkey" FOREIGN KEY ("packId") REFERENCES "CreditPack"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written guards
ALTER TABLE "User" ADD CONSTRAINT "User_credit_balance_non_negative" CHECK ("creditBalance" >= 0);
ALTER TABLE "GenerationJob" ADD CONSTRAINT "GenerationJob_credits_charged_non_negative" CHECK ("creditsCharged" >= 0);
ALTER TABLE "CreditLedger" ADD CONSTRAINT "CreditLedger_delta_non_zero" CHECK ("delta" <> 0);
ALTER TABLE "CreditLedger" ADD CONSTRAINT "CreditLedger_balance_after_non_negative" CHECK ("balanceAfter" >= 0);
ALTER TABLE "CreditPack" ADD CONSTRAINT "CreditPack_credits_positive" CHECK ("credits" > 0);
ALTER TABLE "CreditOrder" ADD CONSTRAINT "CreditOrder_credits_positive" CHECK ("credits" > 0);
ALTER TABLE "CreditOrder" ADD CONSTRAINT "CreditOrder_amount_non_negative" CHECK ("amountMinor" >= 0);

-- The ledger is append-only: rows can never be changed (deleting a user still cascades).
CREATE FUNCTION "credit_ledger_no_update"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'CreditLedger rows are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "CreditLedger_no_update" BEFORE UPDATE ON "CreditLedger" FOR EACH ROW EXECUTE FUNCTION "credit_ledger_no_update"();
