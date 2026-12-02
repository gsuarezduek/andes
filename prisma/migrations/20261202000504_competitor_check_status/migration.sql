-- CreateEnum
CREATE TYPE "CompetitorCheckStatus" AS ENUM ('pending', 'running', 'ok', 'error', 'timeout');

-- AlterTable
ALTER TABLE "competitor_price_settings" ADD COLUMN     "connector_retries" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "connector_timeout_seconds" INTEGER NOT NULL DEFAULT 60;

-- AlterTable
ALTER TABLE "competitors" ADD COLUMN     "check_status" "CompetitorCheckStatus",
ADD COLUMN     "last_attempt_at" TIMESTAMP(3),
ADD COLUMN     "last_attempts" INTEGER,
ADD COLUMN     "last_error" TEXT,
ADD COLUMN     "last_ok_at" TIMESTAMP(3);

-- Corridas que quedaron abiertas (el proceso murió a mitad de camino: deploy,
-- reinicio o timeout) trababan para siempre el botón "Actualizar precios
-- ahora" — se cierran como error.
UPDATE "competitor_check_runs"
SET "finished_at" = NOW(),
    "result" = 'error',
    "message" = 'Interrumpida: la corrida nunca terminó (cerrada por la migración v130).'
WHERE "finished_at" IS NULL;

-- Último OK real de cada competidor automático: el último precio encontrado.
UPDATE "competitors" c
SET "last_ok_at" = sub.last_ok,
    "check_status" = 'ok'
FROM (
  SELECT "competitor_id", MAX("checked_at") AS last_ok
  FROM "competitor_price_checks"
  WHERE "status" IN ('auto_found', 'verified', 'needs_review')
  GROUP BY "competitor_id"
) sub
WHERE c."id" = sub."competitor_id" AND c."adapter_key" <> 'manual';
