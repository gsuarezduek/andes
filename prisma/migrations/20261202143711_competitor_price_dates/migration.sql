-- AlterTable
ALTER TABLE "competitor_car_prices" ADD COLUMN     "days" INTEGER,
ADD COLUMN     "pickup_date" DATE,
ADD COLUMN     "quote_url" TEXT,
ADD COLUMN     "return_date" DATE,
ADD COLUMN     "total_price" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "competitor_price_settings" ADD COLUMN     "date_tolerance_days" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "stale_price_days" INTEGER NOT NULL DEFAULT 7;
