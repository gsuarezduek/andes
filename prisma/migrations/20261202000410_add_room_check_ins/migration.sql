-- AlterTable
ALTER TABLE "rooms" ADD COLUMN     "address" TEXT,
ADD COLUMN     "inventory_items" JSONB;

-- CreateTable
CREATE TABLE "room_contract_versions" (
    "id" TEXT NOT NULL,
    "es_title" TEXT NOT NULL,
    "es_body" TEXT NOT NULL,
    "en_title" TEXT NOT NULL,
    "en_body" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_contract_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "room_check_ins" (
    "id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "draft_id" TEXT NOT NULL,
    "language" "Language" NOT NULL DEFAULT 'es',
    "guest_name" TEXT NOT NULL,
    "guest_doc_number" TEXT NOT NULL,
    "guest_nationality" TEXT,
    "guest_address" TEXT,
    "guest_country" TEXT,
    "guest_phone" TEXT,
    "guest_email" TEXT,
    "emergency_contact" TEXT,
    "card_brand" TEXT,
    "card_last4" TEXT,
    "document_keys" JSONB NOT NULL,
    "inventory" JSONB NOT NULL,
    "inventory_notes" TEXT,
    "room_name" TEXT NOT NULL,
    "room_address" TEXT,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "check_in_time" TEXT NOT NULL,
    "check_out_time" TEXT NOT NULL,
    "currency" "Currency" NOT NULL,
    "total_amount" DECIMAL(12,2) NOT NULL,
    "paid_amount" DECIMAL(12,2) NOT NULL,
    "guarantee_amount" DECIMAL(12,2),
    "guarantee_currency" "Currency",
    "guarantee_method_name" TEXT,
    "contract_version_id" TEXT,
    "signature_key" TEXT NOT NULL,
    "signer_name" TEXT NOT NULL,
    "user_id" TEXT,
    "user_name" TEXT NOT NULL,
    "pdf_generated_at" TIMESTAMP(3),
    "client_email_status" "ActaEmailStatus",
    "client_email_error" TEXT,
    "client_email_sent_at" TIMESTAMP(3),
    "admin_email_status" "ActaEmailStatus",
    "admin_email_error" TEXT,
    "admin_email_sent_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "room_check_ins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "room_contract_versions_created_at_idx" ON "room_contract_versions"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "room_check_ins_booking_id_key" ON "room_check_ins"("booking_id");

-- CreateIndex
CREATE UNIQUE INDEX "room_check_ins_draft_id_key" ON "room_check_ins"("draft_id");

-- AddForeignKey
ALTER TABLE "room_contract_versions" ADD CONSTRAINT "room_contract_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_check_ins" ADD CONSTRAINT "room_check_ins_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "room_bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_check_ins" ADD CONSTRAINT "room_check_ins_contract_version_id_fkey" FOREIGN KEY ("contract_version_id") REFERENCES "room_contract_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "room_check_ins" ADD CONSTRAINT "room_check_ins_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
