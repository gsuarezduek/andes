-- AlterTable
ALTER TABLE "condition_settings" ADD COLUMN     "long_rental_tiers" JSONB NOT NULL DEFAULT '[{"overDays":7,"percent":10},{"overDays":15,"percent":15}]';
