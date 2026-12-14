-- AlterTable
ALTER TABLE "condition_settings" ADD COLUMN     "web_rates_applied_at" TIMESTAMP(3),
ADD COLUMN     "web_rates_error" TEXT,
ADD COLUMN     "web_rates_from_rule" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "web_rates_rule_since" TIMESTAMP(3),
ALTER COLUMN "long_rental_tiers" SET DEFAULT '[{"fromDays":7,"percent":10},{"fromDays":15,"percent":15},{"fromDays":30,"percent":20}]';

-- CreateTable
CREATE TABLE "web_rate_changes" (
    "id" TEXT NOT NULL,
    "batch_id" TEXT NOT NULL,
    "wp_car_id" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "old_cost" DECIMAL(12,2) NOT NULL,
    "new_cost" DECIMAL(12,2) NOT NULL,
    "author" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'rule',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "web_rate_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "web_rate_changes_batch_id_idx" ON "web_rate_changes"("batch_id");

-- CreateIndex
CREATE INDEX "web_rate_changes_kind_created_at_idx" ON "web_rate_changes"("kind", "created_at");


-- Regla de alquiler largo pedida por el dueño (v221): 10 % desde 7 días,
-- 15 % desde 15 y 20 % desde 30 (antes "más de N días"). Queda en el
-- historial de Configuración con lo que había antes.
INSERT INTO "condition_settings_edits" ("id", "changes", "edited_by_name", "created_at")
SELECT 'v221-long-rental-tiers',
       jsonb_build_array(jsonb_build_object(
         'field', 'Descuento por alquiler largo',
         'from', "long_rental_tiers"::text,
         'to', '10 % desde 7 días, 15 % desde 15 días, 20 % desde 30 días')),
       'Andes (v221, regla pedida por el dueño)',
       CURRENT_TIMESTAMP
FROM "condition_settings" WHERE "id" = 1;

UPDATE "condition_settings"
SET "long_rental_tiers" = '[{"fromDays":7,"percent":10},{"fromDays":15,"percent":15},{"fromDays":30,"percent":20}]'
WHERE "id" = 1;
