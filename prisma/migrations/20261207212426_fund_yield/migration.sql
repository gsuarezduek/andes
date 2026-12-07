-- AlterEnum
ALTER TYPE "FundMovementType" ADD VALUE 'yield';

-- AlterTable
ALTER TABLE "fund_movements" ADD COLUMN     "reported_balance" DECIMAL(14,2);
