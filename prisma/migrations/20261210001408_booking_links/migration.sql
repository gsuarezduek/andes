-- AlterTable
ALTER TABLE "rental_quotes" ADD COLUMN     "booked_at" TIMESTAMP(3),
ADD COLUMN     "booked_rental_id" TEXT,
ADD COLUMN     "booking_lang" TEXT,
ADD COLUMN     "booking_token" TEXT,
ADD COLUMN     "booking_url" TEXT,
ADD COLUMN     "hold_until" TIMESTAMP(3),
ADD COLUMN     "is_test" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "link_opened_at" TIMESTAMP(3),
ADD COLUMN     "wp_car_id" INTEGER;

-- AlterTable
ALTER TABLE "whatsapp_bot_config" ADD COLUMN     "booking_link_minutes" INTEGER NOT NULL DEFAULT 30;

-- CreateIndex
CREATE UNIQUE INDEX "rental_quotes_booking_token_key" ON "rental_quotes"("booking_token");

-- CreateIndex
CREATE UNIQUE INDEX "rental_quotes_booked_rental_id_key" ON "rental_quotes"("booked_rental_id");

-- CreateIndex
CREATE INDEX "rental_quotes_hold_until_idx" ON "rental_quotes"("hold_until");

-- AddForeignKey
ALTER TABLE "rental_quotes" ADD CONSTRAINT "rental_quotes_booked_rental_id_fkey" FOREIGN KEY ("booked_rental_id") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

