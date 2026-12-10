-- v175: etiquetas de WhatsApp en tres grupos (estado, alertas, tema y fuente)
-- y lectura de adjuntos. Los datos se pasan al esquema nuevo en la migración
-- siguiente (whatsapp_labels_data), según la tabla aprobada por el dueño.

-- 1) Respaldo de las etiquetas tal como estaban, antes de tocar nada.
CREATE TABLE "whatsapp_labels_backup_v175" (
    "id" TEXT NOT NULL,
    "category" TEXT,
    "category_manual" BOOLEAN NOT NULL,
    "source" TEXT,
    "pending_confirmation_at" TIMESTAMP(3),
    "follow_up_at" TIMESTAMP(3),
    "confirmed_at" TIMESTAMP(3),
    "transferred_at" TIMESTAMP(3),
    "alert_term" TEXT,
    "alert_at" TIMESTAMP(3),
    "backed_up_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "whatsapp_labels_backup_v175_pkey" PRIMARY KEY ("id")
);

INSERT INTO "whatsapp_labels_backup_v175"
  ("id", "category", "category_manual", "source", "pending_confirmation_at", "follow_up_at",
   "confirmed_at", "transferred_at", "alert_term", "alert_at", "backed_up_at")
SELECT "id", "category"::text, "category_manual", "source"::text, "pending_confirmation_at", "follow_up_at",
       "confirmed_at", "transferred_at", "alert_term", "alert_at", CURRENT_TIMESTAMP
FROM "whatsapp_conversations";

-- 2) Tema: se renombran los valores (los chats conservan su tema). Tabla aprobada:
--    Consulta → Reserva nueva, Reserva → Cambio de reserva, Pago → Comprobante,
--    Cortesía → Otro. Reclamo, Proveedor y CV quedan igual. Sin tema sigue sin tema.
ALTER TYPE "WhatsAppCategory" RENAME VALUE 'inquiry' TO 'new_booking';
ALTER TYPE "WhatsAppCategory" RENAME VALUE 'booking' TO 'booking_change';
ALTER TYPE "WhatsAppCategory" RENAME VALUE 'payment' TO 'receipt';
ALTER TYPE "WhatsAppCategory" RENAME VALUE 'courtesy' TO 'other';

-- 3) Fuente: "Cliente repetido".
ALTER TYPE "WhatsAppSource" ADD VALUE 'repeat_customer';

-- 4) Estado del chat.
CREATE TYPE "WhatsAppChatStatus" AS ENUM ('new', 'quoted', 'to_confirm', 'confirmed', 'lost');

ALTER TABLE "whatsapp_conversations" ADD COLUMN     "courtesy_only" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "follow_up_by_team" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "source_manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" "WhatsAppChatStatus" NOT NULL DEFAULT 'new',
ADD COLUMN     "status_changed_at" TIMESTAMP(3),
ADD COLUMN     "status_manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "urgent_at" TIMESTAMP(3),
ADD COLUMN     "urgent_dismissed_at" TIMESTAMP(3);

-- 5) Reglas automáticas.
ALTER TABLE "whatsapp_bot_config" ADD COLUMN     "deposit_percent" INTEGER,
ADD COLUMN     "rule_confirmed" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "rule_quoted" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "rule_to_confirm" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "urgent_hours" INTEGER NOT NULL DEFAULT 12;

-- 6) Lo que la IA lee de cada adjunto.
ALTER TABLE "whatsapp_media" ADD COLUMN     "analysis" JSONB,
ADD COLUMN     "analyzed_at" TIMESTAMP(3);

-- 7) Notas internas del chat.
CREATE TABLE "whatsapp_chat_notes" (
    "id" TEXT NOT NULL,
    "conversation_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,
    "message_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_chat_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "whatsapp_chat_notes_message_id_key" ON "whatsapp_chat_notes"("message_id");
CREATE INDEX "whatsapp_chat_notes_conversation_id_created_at_idx" ON "whatsapp_chat_notes"("conversation_id", "created_at");

ALTER TABLE "whatsapp_chat_notes" ADD CONSTRAINT "whatsapp_chat_notes_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "whatsapp_conversations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "whatsapp_chat_notes" ADD CONSTRAINT "whatsapp_chat_notes_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
