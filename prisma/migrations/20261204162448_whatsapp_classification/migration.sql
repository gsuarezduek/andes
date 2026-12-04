-- CreateEnum
CREATE TYPE "WhatsAppCategory" AS ENUM ('inquiry', 'booking', 'claim', 'payment', 'job', 'vendor', 'courtesy');

-- CreateEnum
CREATE TYPE "WhatsAppJobStatus" AS ENUM ('seen', 'discarded', 'interview');

-- CreateEnum
CREATE TYPE "WhatsAppSource" AS ENUM ('google', 'instagram', 'facebook', 'website', 'referral');

-- CreateEnum
CREATE TYPE "WhatsAppLostReason" AS ENUM ('price', 'no_availability', 'rented_elsewhere', 'no_reply', 'other');

-- AlterTable
ALTER TABLE "whatsapp_bot_config" ADD COLUMN     "alert_words" JSONB NOT NULL DEFAULT '["defensa del consumidor", "abogado", "retención", "daños", "reclamo"]',
ADD COLUMN     "auto_read_courtesy" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "business_close_hour" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "business_open_hour" INTEGER NOT NULL DEFAULT 9,
ADD COLUMN     "classify_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "inquiry_follow_up_hours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "sla_minutes" INTEGER NOT NULL DEFAULT 120;

-- AlterTable
ALTER TABLE "whatsapp_conversations" ADD COLUMN     "alert_at" TIMESTAMP(3),
ADD COLUMN     "alert_term" TEXT,
ADD COLUMN     "category" "WhatsAppCategory",
ADD COLUMN     "category_manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "classified_at" TIMESTAMP(3),
ADD COLUMN     "job_status" "WhatsAppJobStatus",
ADD COLUMN     "source" "WhatsAppSource";

-- CreateTable
CREATE TABLE "whatsapp_inquiries" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "start_date" DATE,
    "end_date" DATE,
    "pickup_time" TEXT,
    "return_time" TEXT,
    "pickup_place" TEXT,
    "return_place" TEXT,
    "passengers" INTEGER,
    "car_category" TEXT,
    "extras" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "won_at" TIMESTAMP(3),
    "rental_id" TEXT,
    "lost_at" TIMESTAMP(3),
    "lost_reason" "WhatsAppLostReason",
    "lost_note" TEXT,
    "lost_by_name" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_inquiries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "whatsapp_inquiries_conversation_id_opened_at_idx" ON "whatsapp_inquiries"("conversation_id", "opened_at");

-- CreateIndex
CREATE INDEX "whatsapp_inquiries_opened_at_idx" ON "whatsapp_inquiries"("opened_at");

-- CreateIndex
CREATE INDEX "whatsapp_inquiries_rental_id_idx" ON "whatsapp_inquiries"("rental_id");

-- AddForeignKey
ALTER TABLE "whatsapp_inquiries" ADD CONSTRAINT "whatsapp_inquiries_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "whatsapp_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "whatsapp_inquiries" ADD CONSTRAINT "whatsapp_inquiries_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Como mucho una consulta abierta por conversación (Prisma no expresa índices parciales).
CREATE UNIQUE INDEX "whatsapp_inquiries_one_open_per_conversation" ON "whatsapp_inquiries"("conversation_id") WHERE "won_at" IS NULL AND "lost_at" IS NULL;
