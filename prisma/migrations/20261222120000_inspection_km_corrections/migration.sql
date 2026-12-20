-- CreateTable
CREATE TABLE "inspection_km_corrections" (
    "id" TEXT NOT NULL,
    "inspection_id" TEXT NOT NULL,
    "km" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "user_id" TEXT,
    "user_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inspection_km_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inspection_km_corrections_inspection_id_idx" ON "inspection_km_corrections"("inspection_id");

-- AddForeignKey
ALTER TABLE "inspection_km_corrections" ADD CONSTRAINT "inspection_km_corrections_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inspection_km_corrections" ADD CONSTRAINT "inspection_km_corrections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
