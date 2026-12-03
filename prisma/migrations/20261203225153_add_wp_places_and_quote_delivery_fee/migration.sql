-- AlterTable
ALTER TABLE "rental_quotes" ADD COLUMN     "delivery_fee" DECIMAL(12,2),
ADD COLUMN     "pickup_place_id" INTEGER,
ADD COLUMN     "pickup_place_name" TEXT,
ADD COLUMN     "return_place_id" INTEGER,
ADD COLUMN     "return_place_name" TEXT;

-- CreateTable
CREATE TABLE "wp_places" (
    "id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "ordering" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wp_places_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wp_location_fees" (
    "id" INTEGER NOT NULL,
    "from_place_id" INTEGER NOT NULL,
    "to_place_id" INTEGER NOT NULL,
    "daily" BOOLEAN NOT NULL,
    "cost" DECIMAL(12,2) NOT NULL,
    "tax_percent" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "invert" BOOLEAN NOT NULL,
    "any_oneway" BOOLEAN NOT NULL,
    "los_override" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wp_location_fees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wp_car_places" (
    "wp_car_id" INTEGER NOT NULL,
    "pickup_place_ids" INTEGER[],
    "return_place_ids" INTEGER[],
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wp_car_places_pkey" PRIMARY KEY ("wp_car_id")
);
