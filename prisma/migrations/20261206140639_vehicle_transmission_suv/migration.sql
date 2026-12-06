-- CreateEnum
CREATE TYPE "Transmission" AS ENUM ('manual', 'automatic');

-- AlterTable
ALTER TABLE "vehicles" ADD COLUMN     "is_suv" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "transmission" "Transmission";
