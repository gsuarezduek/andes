-- v306: lo mismo que v304 (own_account_discounts_optional), ahora en las
-- cuentas de asociados: el descuento deja de aplicarse siempre y pasa a ser
-- opcional (casilla al cargar el pago). Si la cuenta ya tenía uno opcional,
-- manda ese. Los pagos ya cargados no cambian: cada línea guarda su propio %.
UPDATE "payment_methods"
SET "optional_discount_percent" = COALESCE(NULLIF("optional_discount_percent", 0), -"adjustment_percent"),
    "adjustment_percent" = NULL
WHERE "ownership" = 'associate'
  AND "adjustment_percent" < 0
  AND "adjustment_percent" > -100;
