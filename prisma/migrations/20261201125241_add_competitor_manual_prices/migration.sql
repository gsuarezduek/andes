-- AlterTable
ALTER TABLE "competitors" ALTER COLUMN "url" DROP NOT NULL;

-- CreateTable
CREATE TABLE "competitor_cars" (
    "id" TEXT NOT NULL,
    "competitor_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitor_cars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitor_car_prices" (
    "id" TEXT NOT NULL,
    "car_id" TEXT NOT NULL,
    "daily_price" DECIMAL(12,2) NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'ars',
    "note" TEXT,
    "quoted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,

    CONSTRAINT "competitor_car_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "competitor_cars_competitor_id_label_key" ON "competitor_cars"("competitor_id", "label");

-- CreateIndex
CREATE INDEX "competitor_car_prices_car_id_quoted_at_idx" ON "competitor_car_prices"("car_id", "quoted_at");

-- AddForeignKey
ALTER TABLE "competitor_cars" ADD CONSTRAINT "competitor_cars_competitor_id_fkey" FOREIGN KEY ("competitor_id") REFERENCES "competitors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_cars" ADD CONSTRAINT "competitor_cars_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "competitor_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_car_prices" ADD CONSTRAINT "competitor_car_prices_car_id_fkey" FOREIGN KEY ("car_id") REFERENCES "competitor_cars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_car_prices" ADD CONSTRAINT "competitor_car_prices_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
