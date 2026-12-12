-- CreateEnum
CREATE TYPE "VehicleBlockWebStatus" AS ENUM ('pending', 'synced', 'failed', 'skipped');

-- CreateTable
CREATE TABLE "vehicle_blocks" (
    "id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "start_at" TIMESTAMP(3) NOT NULL,
    "end_at" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT,
    "released_at" TIMESTAMP(3),
    "released_by_id" TEXT,
    "released_by_name" TEXT,
    "wp_order_id" INTEGER,
    "web_status" "VehicleBlockWebStatus" NOT NULL DEFAULT 'pending',
    "web_error" TEXT,
    "web_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vehicle_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_blocks_wp_order_id_key" ON "vehicle_blocks"("wp_order_id");

-- CreateIndex
CREATE INDEX "vehicle_blocks_vehicle_id_start_at_idx" ON "vehicle_blocks"("vehicle_id", "start_at");

-- CreateIndex
CREATE INDEX "vehicle_blocks_end_at_idx" ON "vehicle_blocks"("end_at");

-- CreateIndex
CREATE INDEX "vehicle_blocks_web_status_idx" ON "vehicle_blocks"("web_status");

-- AddForeignKey
ALTER TABLE "vehicle_blocks" ADD CONSTRAINT "vehicle_blocks_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_blocks" ADD CONSTRAINT "vehicle_blocks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_blocks" ADD CONSTRAINT "vehicle_blocks_released_by_id_fkey" FOREIGN KEY ("released_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

