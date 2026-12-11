-- CreateEnum
CREATE TYPE "RentalVehicleChangeSource" AS ENUM ('sync', 'employee');

-- AlterTable
ALTER TABLE "rentals" ADD COLUMN     "vehicle_edited_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "rental_vehicle_changes" (
    "id" TEXT NOT NULL,
    "rental_id" TEXT NOT NULL,
    "from_vehicle_id" TEXT,
    "from_vehicle_name" TEXT,
    "to_vehicle_id" TEXT,
    "to_vehicle_name" TEXT,
    "source" "RentalVehicleChangeSource" NOT NULL,
    "reason" TEXT,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "rental_vehicle_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "rental_vehicle_changes_rental_id_idx" ON "rental_vehicle_changes"("rental_id");

-- AddForeignKey
ALTER TABLE "rental_vehicle_changes" ADD CONSTRAINT "rental_vehicle_changes_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rental_vehicle_changes" ADD CONSTRAINT "rental_vehicle_changes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill (v187): hasta ahora `client_edited_at` también congelaba el auto, y
-- no se sabe en qué ediciones se cambió. Para no soltar al sync unidades que un
-- empleado pudo haber elegido, las reservas ya editadas quedan con el auto fijo.
-- Las manuales con auto también: el auto lo eligió un empleado al cargarlas.
UPDATE "rentals" SET "vehicle_edited_at" = "client_edited_at"
WHERE "client_edited_at" IS NOT NULL AND "vehicle_auto_assigned" = false;
UPDATE "rentals" SET "vehicle_edited_at" = "created_at"
WHERE "origin" = 'manual' AND "vehicle_id" IS NOT NULL AND "vehicle_edited_at" IS NULL;
