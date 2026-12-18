-- CreateEnum
CREATE TYPE "TrafficFineStatus" AS ENUM ('pending', 'notified', 'charged', 'paid_by_company', 'disputed', 'dismissed');

-- CreateEnum
CREATE TYPE "TrafficFineSource" AS ENUM ('auto', 'manual');

-- CreateTable
CREATE TABLE "traffic_fines" (
    "id" TEXT NOT NULL,
    "vehicle_id" TEXT NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "acta_number" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "has_time" BOOLEAN NOT NULL DEFAULT true,
    "place" TEXT,
    "description" TEXT,
    "amount" DECIMAL(12,2),
    "source" "TrafficFineSource" NOT NULL,
    "status" "TrafficFineStatus" NOT NULL DEFAULT 'pending',
    "rental_id" TEXT,
    "rental_set_by_name" TEXT,
    "notes" TEXT,
    "raw_data" JSONB,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL,
    "status_changed_at" TIMESTAMP(3),
    "status_changed_by_name" TEXT,
    "last_seen_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "traffic_fines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traffic_fine_checks" (
    "id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "jurisdiction" TEXT NOT NULL,
    "source" "TrafficFineSource" NOT NULL,
    "state" TEXT NOT NULL,
    "found_count" INTEGER NOT NULL DEFAULT 0,
    "detail" TEXT,
    "error" TEXT,
    "checked_by_id" TEXT,
    "checked_by_name" TEXT NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "traffic_fine_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "traffic_fines_vehicle_id_idx" ON "traffic_fines"("vehicle_id");

-- CreateIndex
CREATE INDEX "traffic_fines_rental_id_idx" ON "traffic_fines"("rental_id");

-- CreateIndex
CREATE INDEX "traffic_fines_status_idx" ON "traffic_fines"("status");

-- CreateIndex
CREATE UNIQUE INDEX "traffic_fines_jurisdiction_acta_number_key" ON "traffic_fines"("jurisdiction", "acta_number");

-- CreateIndex
CREATE UNIQUE INDEX "traffic_fine_checks_month_jurisdiction_key" ON "traffic_fine_checks"("month", "jurisdiction");

-- AddForeignKey
ALTER TABLE "traffic_fines" ADD CONSTRAINT "traffic_fines_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traffic_fines" ADD CONSTRAINT "traffic_fines_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traffic_fines" ADD CONSTRAINT "traffic_fines_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "traffic_fine_checks" ADD CONSTRAINT "traffic_fine_checks_checked_by_id_fkey" FOREIGN KEY ("checked_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

