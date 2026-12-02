-- v132: las notas de precios manuales con el workaround " | Ver: <url>" pasan
-- ese link al campo quote_url y lo sacan de la nota (el resto de la nota se
-- conserva). Idempotente: una nota ya migrada no vuelve a matchear.
UPDATE "competitor_car_prices"
SET "quote_url" = substring("note" from '\|\s*Ver:\s*(https?://\S+)'),
    "note" = NULLIF(btrim(regexp_replace("note", '\s*\|\s*Ver:\s*https?://\S+', '', 'g')), '')
WHERE "quote_url" IS NULL
  AND "note" ~ '\|\s*Ver:\s*https?://\S+';

-- Una nota que es SOLO "Ver: <url>" (sin el separador), mismo criterio.
UPDATE "competitor_car_prices"
SET "quote_url" = substring("note" from '^\s*Ver:\s*(https?://\S+)'),
    "note" = NULLIF(btrim(regexp_replace("note", '^\s*Ver:\s*https?://\S+', '')), '')
WHERE "quote_url" IS NULL
  AND "note" ~ '^\s*Ver:\s*https?://\S+';
