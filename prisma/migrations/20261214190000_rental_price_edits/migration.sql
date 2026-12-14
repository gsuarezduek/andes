-- AlterTable
ALTER TABLE "rentals" ADD COLUMN     "price_edited_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "rental_price_edits" (
    "id" TEXT NOT NULL,
    "rental_id" TEXT NOT NULL,
    "previous_total" DECIMAL(12,2),
    "new_total" DECIMAL(12,2) NOT NULL,
    "summary" TEXT NOT NULL,
    "after_handover" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_price_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rental_price_edits_rental_id_idx" ON "rental_price_edits"("rental_id");

-- AddForeignKey
ALTER TABLE "rental_price_edits" ADD CONSTRAINT "rental_price_edits_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_price_edits" ADD CONSTRAINT "rental_price_edits_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
