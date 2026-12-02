-- AlterTable
ALTER TABLE "competitor_alert_settings" ADD COLUMN     "high_occupancy_pct" INTEGER NOT NULL DEFAULT 80,
ADD COLUMN     "low_occupancy_pct" INTEGER NOT NULL DEFAULT 40,
ADD COLUMN     "scarcity_margin_pct" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "target_margin_pct" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "competitor_alerts" ADD COLUMN     "suggested_price" DECIMAL(12,2);
