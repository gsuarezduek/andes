-- CreateTable
CREATE TABLE "rental_web_holds" (
    "id" TEXT NOT NULL,
    "rental_id" TEXT,
    "wp_order_id" INTEGER,
    "published_car_id" INTEGER,
    "published_car_index" INTEGER,
    "published_start_at" TIMESTAMP(3),
    "published_end_at" TIMESTAMP(3),
    "web_status" "VehicleBlockWebStatus" NOT NULL DEFAULT 'pending',
    "web_error" TEXT,
    "web_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rental_web_holds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rental_web_holds_rental_id_key" ON "rental_web_holds"("rental_id");

-- CreateIndex
CREATE UNIQUE INDEX "rental_web_holds_wp_order_id_key" ON "rental_web_holds"("wp_order_id");

-- CreateIndex
CREATE INDEX "rental_web_holds_web_status_idx" ON "rental_web_holds"("web_status");

-- AddForeignKey
ALTER TABLE "rental_web_holds" ADD CONSTRAINT "rental_web_holds_rental_id_fkey" FOREIGN KEY ("rental_id") REFERENCES "rentals"("id") ON DELETE SET NULL ON UPDATE CASCADE;

