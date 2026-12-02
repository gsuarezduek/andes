-- AlterTable
ALTER TABLE "rentals" ADD COLUMN     "booking_wp_car_id" INTEGER,
ADD COLUMN     "vehicle_auto_assigned" BOOLEAN NOT NULL DEFAULT false;
