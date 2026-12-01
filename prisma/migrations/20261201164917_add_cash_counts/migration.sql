-- CreateTable
CREATE TABLE "cash_counts" (
    "id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "counted_by_id" TEXT,
    "counted_by_name" TEXT NOT NULL,
    "matches" BOOLEAN NOT NULL,
    "expected_ars" DECIMAL(14,2) NOT NULL,
    "expected_usd" DECIMAL(14,2) NOT NULL,
    "counted_ars" DECIMAL(14,2) NOT NULL,
    "counted_usd" DECIMAL(14,2) NOT NULL,
    "note" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by_id" TEXT,
    "reviewed_by_name" TEXT,
    "review_note" TEXT,

    CONSTRAINT "cash_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_counts_created_at_idx" ON "cash_counts"("created_at");

-- CreateIndex
CREATE INDEX "cash_counts_matches_reviewed_at_idx" ON "cash_counts"("matches", "reviewed_at");

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_counted_by_id_fkey" FOREIGN KEY ("counted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
