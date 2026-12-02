-- CreateEnum
CREATE TYPE "CompetitorAlertBase" AS ENUM ('average', 'minimum');

-- CreateEnum
CREATE TYPE "CompetitorAlertRule" AS ENUM ('cheaper', 'pricier', 'low_availability', 'stale', 'weekly_change');

-- CreateEnum
CREATE TYPE "CompetitorAlertStatus" AS ENUM ('new', 'seen', 'resolved');

-- CreateTable
CREATE TABLE "competitor_alert_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "diff_threshold_pct" INTEGER NOT NULL DEFAULT 15,
    "base_mode" "CompetitorAlertBase" NOT NULL DEFAULT 'average',
    "min_competitors_with_price" INTEGER NOT NULL DEFAULT 2,
    "stockout_threshold_pct" INTEGER NOT NULL DEFAULT 50,
    "min_competitors_quoting" INTEGER NOT NULL DEFAULT 2,
    "weekly_change_pct" INTEGER NOT NULL DEFAULT 20,
    "rule_cheaper" BOOLEAN NOT NULL DEFAULT true,
    "rule_pricier" BOOLEAN NOT NULL DEFAULT true,
    "rule_low_availability" BOOLEAN NOT NULL DEFAULT true,
    "rule_stale" BOOLEAN NOT NULL DEFAULT true,
    "rule_weekly_change" BOOLEAN NOT NULL DEFAULT true,
    "daily_hour" INTEGER NOT NULL DEFAULT 8,
    "last_daily_run_on" DATE,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "competitor_alert_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitor_alert_overrides" (
    "id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "offset_days" INTEGER NOT NULL,
    "diff_threshold_pct" INTEGER NOT NULL,

    CONSTRAINT "competitor_alert_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competitor_alerts" (
    "id" TEXT NOT NULL,
    "rule" "CompetitorAlertRule" NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" "CompetitorAlertStatus" NOT NULL DEFAULT 'new',
    "category_id" TEXT,
    "category_label" TEXT NOT NULL,
    "offset_days" INTEGER NOT NULL,
    "competitor_id" TEXT,
    "competitor_name" TEXT,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "suggested_action" TEXT,
    "snoozed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "seen_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "resolved_by_id" TEXT,
    "resolved_by_name" TEXT,
    "resolution_reason" TEXT,

    CONSTRAINT "competitor_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "competitor_alert_overrides_category_id_offset_days_key" ON "competitor_alert_overrides"("category_id", "offset_days");

-- CreateIndex
CREATE INDEX "competitor_alerts_status_created_at_idx" ON "competitor_alerts"("status", "created_at");

-- CreateIndex
CREATE INDEX "competitor_alerts_fingerprint_idx" ON "competitor_alerts"("fingerprint");

-- AddForeignKey
ALTER TABLE "competitor_alert_overrides" ADD CONSTRAINT "competitor_alert_overrides_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "competitor_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_alerts" ADD CONSTRAINT "competitor_alerts_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "competitor_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_alerts" ADD CONSTRAINT "competitor_alerts_competitor_id_fkey" FOREIGN KEY ("competitor_id") REFERENCES "competitors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competitor_alerts" ADD CONSTRAINT "competitor_alerts_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
