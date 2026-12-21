-- AlterTable
ALTER TABLE "season_rates" ALTER COLUMN "diff_percent" SET DATA TYPE DECIMAL(9,4);

-- CreateTable
CREATE TABLE "pricing_publish" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "inputs" JSONB,
    "rate" DECIMAL(12,2),
    "status" TEXT NOT NULL DEFAULT 'idle',
    "last_error" TEXT,
    "last_attempt_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "published_by_name" TEXT,
    "requested_by_name" TEXT,
    "locked_until" TIMESTAMP(3),
    "seasons_snapshot" JSONB,
    "rates_snapshot" JSONB,
    "snapshot_at" TIMESTAMP(3),
    "last_summary" TEXT,

    CONSTRAINT "pricing_publish_pkey" PRIMARY KEY ("id")
);

INSERT INTO "pricing_publish" ("id") VALUES (1);
