-- CreateEnum
CREATE TYPE "CashCountSource" AS ENUM ('home', 'account');

-- AlterTable
ALTER TABLE "cash_counts" ADD COLUMN     "account_name" TEXT,
ADD COLUMN     "adjusted_at" TIMESTAMP(3),
ADD COLUMN     "adjusted_by_id" TEXT,
ADD COLUMN     "adjusted_by_name" TEXT,
ADD COLUMN     "adjustment_ars" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "adjustment_usd" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "adjustment_voided_at" TIMESTAMP(3),
ADD COLUMN     "adjustment_voided_by_id" TEXT,
ADD COLUMN     "adjustment_voided_by_name" TEXT,
ADD COLUMN     "payment_method_id" TEXT,
ADD COLUMN     "source" "CashCountSource" NOT NULL DEFAULT 'home';

-- CreateIndex
CREATE INDEX "cash_counts_payment_method_id_created_at_idx" ON "cash_counts"("payment_method_id", "created_at");

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_payment_method_id_fkey" FOREIGN KEY ("payment_method_id") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_adjusted_by_id_fkey" FOREIGN KEY ("adjusted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_adjustment_voided_by_id_fkey" FOREIGN KEY ("adjustment_voided_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
