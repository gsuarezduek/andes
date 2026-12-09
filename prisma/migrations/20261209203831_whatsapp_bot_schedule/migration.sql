-- AlterTable
ALTER TABLE "whatsapp_bot_config" ADD COLUMN     "schedule_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "schedule_from_hour" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "schedule_to_hour" INTEGER NOT NULL DEFAULT 8;
