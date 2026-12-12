-- AlterTable
ALTER TABLE "cash_movement_edits" ADD COLUMN     "api_token_id" TEXT;

-- AlterTable
ALTER TABLE "fund_movements" ADD COLUMN     "api_request_key" TEXT,
ADD COLUMN     "api_token_id" TEXT,
ADD COLUMN     "api_token_name" TEXT,
ADD COLUMN     "recorded_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "fund_movements_api_token_id_api_request_key_key" ON "fund_movements"("api_token_id", "api_request_key");

-- AddForeignKey
ALTER TABLE "fund_movements" ADD CONSTRAINT "fund_movements_api_token_id_fkey" FOREIGN KEY ("api_token_id") REFERENCES "api_tokens"("id") ON DELETE SET NULL ON UPDATE CASCADE;

