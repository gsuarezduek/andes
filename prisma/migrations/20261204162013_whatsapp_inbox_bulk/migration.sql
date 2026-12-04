-- AlterTable
ALTER TABLE "whatsapp_conversations" ADD COLUMN     "archived_at" TIMESTAMP(3),
ADD COLUMN     "handled_at" TIMESTAMP(3),
ADD COLUMN     "marked_unread_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "whatsapp_media" ADD COLUMN     "file_name" TEXT;
