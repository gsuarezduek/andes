-- AlterTable
ALTER TABLE "cash_movements" ADD COLUMN     "api_request_key" TEXT,
ADD COLUMN     "api_token_id" TEXT,
ADD COLUMN     "api_token_name" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "cash_movements_api_token_id_api_request_key_key" ON "cash_movements"("api_token_id", "api_request_key");

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_api_token_id_fkey" FOREIGN KEY ("api_token_id") REFERENCES "api_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

