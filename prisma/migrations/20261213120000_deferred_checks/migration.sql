-- AlterTable
ALTER TABLE "cash_movements" ADD COLUMN     "check_number" TEXT,
ADD COLUMN     "check_void_reason" TEXT,
ADD COLUMN     "check_voided_at" TIMESTAMP(3),
ADD COLUMN     "debit_confirmed_at" TIMESTAMP(3),
ADD COLUMN     "debit_confirmed_by_name" TEXT,
ADD COLUMN     "debit_date" TIMESTAMP(3),
ADD COLUMN     "is_check" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "cash_movements_debit_date_idx" ON "cash_movements"("debit_date");

