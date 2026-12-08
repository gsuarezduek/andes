-- CreateEnum
CREATE TYPE "WhatsAppCloseReason" AS ENUM ('manual', 'inactive');

-- AlterTable
ALTER TABLE "whatsapp_conversations" ADD COLUMN "archived_reason" "WhatsAppCloseReason";

-- AlterTable
ALTER TABLE "whatsapp_bot_config" ADD COLUMN "auto_close_inactive" BOOLEAN NOT NULL DEFAULT false;
