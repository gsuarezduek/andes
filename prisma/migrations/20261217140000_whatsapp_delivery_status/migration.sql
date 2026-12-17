-- CreateEnum
CREATE TYPE "WhatsAppDeliveryStatus" AS ENUM ('sent', 'delivered', 'read', 'failed');

-- AlterTable
ALTER TABLE "whatsapp_messages" ADD COLUMN     "delivery_error" TEXT,
ADD COLUMN     "delivery_status" "WhatsAppDeliveryStatus";

-- AlterTable
ALTER TABLE "whatsapp_media" ADD COLUMN     "public_until" TIMESTAMP(3);

