-- CreateTable
CREATE TABLE "wp_car_rates" (
    "wp_car_id" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "cost" DECIMAL(12,2) NOT NULL,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wp_car_rates_pkey" PRIMARY KEY ("wp_car_id","days")
);
