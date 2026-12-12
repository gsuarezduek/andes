-- CreateTable
CREATE TABLE "wp_optionals" (
    "wp_id" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "cost" DECIMAL(12,2),
    "per_day" BOOLEAN NOT NULL DEFAULT false,
    "has_many" BOOLEAN NOT NULL DEFAULT false,
    "synced_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wp_optionals_pkey" PRIMARY KEY ("wp_id")
);

