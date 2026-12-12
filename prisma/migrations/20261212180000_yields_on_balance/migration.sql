-- AlterTable
ALTER TABLE "payment_methods" ADD COLUMN "yields_on_balance" BOOLEAN NOT NULL DEFAULT false;

-- SAS Mercado Pago: todo el saldo disponible rinde (pedido del dueño, v191).
-- No existe en las bases locales: ahí no cambia nada.
UPDATE "payment_methods" SET "yields_on_balance" = true WHERE "id" = 'cmrz58ssv0003qi0p821znmlu';
