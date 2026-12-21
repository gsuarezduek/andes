-- CreateTable
CREATE TABLE "llm_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "api_key_enc" TEXT,
    "api_key_last4" TEXT,
    "updated_by_id" TEXT,
    "updated_by_name" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "llm_settings_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "llm_settings" ADD CONSTRAINT "llm_settings_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
