-- Presupuestos en dólares (v275): moneda del presupuesto y dólar de precios
-- con el que se pasaron a dólares el traslado y los extras.
ALTER TABLE "rental_quotes" ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'ars',
ADD COLUMN "fx_rate" DECIMAL(12,2);
