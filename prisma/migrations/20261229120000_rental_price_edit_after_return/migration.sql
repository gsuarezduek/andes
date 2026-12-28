-- v295: corrección del total de una reserva finalizada (solo admin). El acta
-- descuenta estas filas para seguir mostrando el total que firmó el cliente.
ALTER TABLE "rental_price_edits" ADD COLUMN "after_return" BOOLEAN NOT NULL DEFAULT false;
