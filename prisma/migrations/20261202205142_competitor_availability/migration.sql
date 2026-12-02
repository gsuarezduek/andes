-- CreateEnum
CREATE TYPE "CompetitorPriceAvailability" AS ENUM ('available', 'limited');

-- AlterTable
ALTER TABLE "competitor_car_prices" ADD COLUMN     "availability" "CompetitorPriceAvailability" NOT NULL DEFAULT 'available',
ADD COLUMN     "location" TEXT,
ADD COLUMN     "quoted_model" TEXT;

-- CreateTable
CREATE TABLE "competitor_stockouts" (
    "id" TEXT NOT NULL,
    "competitor_id" TEXT NOT NULL,
    "category_id" TEXT,
    "pickup_date" DATE NOT NULL,
    "return_date" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "car_label" TEXT,
    "note" TEXT,
    "location" TEXT,
    "quote_url" TEXT,
    "quoted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,

    CONSTRAINT "competitor_stockouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "competitor_stockouts_competitor_id_category_id_pickup_date_idx" ON "competitor_stockouts"("competitor_id", "category_id", "pickup_date");

-- AddForeignKey
ALTER TABLE "competitor_stockouts" ADD CONSTRAINT "competitor_stockouts_competitor_id_fkey" FOREIGN KEY ("competitor_id") REFERENCES "competitors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_stockouts" ADD CONSTRAINT "competitor_stockouts_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "competitor_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_stockouts" ADD CONSTRAINT "competitor_stockouts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
