-- AlterTable
ALTER TABLE "rentals" ADD COLUMN     "booking_car_index" INTEGER,
ADD COLUMN     "booking_end_at" TIMESTAMP(3),
ADD COLUMN     "booking_start_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "rental_web_edits" (
    "id" TEXT NOT NULL,
    "rental_id" TEXT NOT NULL,
    "cancel_requested" BOOLEAN NOT NULL DEFAULT false,
    "web_status" "VehicleBlockWebStatus" NOT NULL DEFAULT 'pending',
    "web_error" TEXT,
    "web_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rental_web_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rental_web_edits_rental_id_key" ON "rental_web_edits"("rental_id");

-- CreateIndex
CREATE INDEX "rental_web_edits_web_status_idx" ON "rental_web_edits"("web_status");

-- AddForeignKey
ALTER TABLE "rental_web_edits" ADD CONSTRAINT "rental_web_edits_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

