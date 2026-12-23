-- v277: reserva en dólares. El historial de «Cambios de precio» guarda la
-- moneda de cada total (pasar a dólares cambia la moneda en el mismo cambio).
ALTER TABLE "rental_price_edits" ADD COLUMN "previous_currency" "Currency" NOT NULL DEFAULT 'ars',
ADD COLUMN "currency" "Currency" NOT NULL DEFAULT 'ars';
