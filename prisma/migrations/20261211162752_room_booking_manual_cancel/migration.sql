-- AlterTable
ALTER TABLE "room_bookings" ADD COLUMN     "cancelled_manually_at" TIMESTAMP(3),
ADD COLUMN     "cancelled_manually_by_name" TEXT;
