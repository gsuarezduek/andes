-- v304: en una cuenta propia el descuento es siempre opcional (casilla al
-- cargar el pago). Los que estaban cargados como "% recargo/descuento"
-- negativo, que se aplicaba siempre, pasan a `optional_discount_percent`.
-- Si la cuenta ya tenía un descuento opcional, manda ese. Los pagos ya
-- cargados no cambian: cada línea guarda su propio %.
UPDATE "payment_methods"
SET "optional_discount_percent" = COALESCE(NULLIF("optional_discount_percent", 0), -"adjustment_percent"),
    "adjustment_percent" = NULL
WHERE "ownership" = 'own'
  AND "is_bitcoin" = false
  AND "adjustment_percent" < 0
  AND "adjustment_percent" > -100;
