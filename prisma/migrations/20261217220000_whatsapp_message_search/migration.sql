-- v250: buscador de la bandeja de WhatsApp sin mayúsculas ni tildes y con índice.
--
-- `andes_search_fold` pliega igual que `foldForSearch` (src/lib/whatsapp/chat-search.ts)
-- para el español: minúsculas y sin tildes, sin cambiar el largo. Con `translate`
-- (y no con la extensión `unaccent`) para que sea IMMUTABLE y se pueda indexar.
-- En plpgsql con COST alto a propósito: una función SQL el planificador la
-- despliega en `translate(lower(…))`, la cree barata y prefiere recorrer la
-- tabla entera antes que usar el índice (probado: 140 ms contra 1,6 ms).
-- Prisma no representa índices por expresión: este queda solo acá, como
-- `whatsapp_inquiries_one_open_per_conversation`. Idempotente a propósito.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE OR REPLACE FUNCTION andes_search_fold(t text) RETURNS text
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE COST 100
AS $$
BEGIN
  RETURN translate(
    lower(t),
    'áàäâãåéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÅÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
    'aaaaaaeeeeiiiiooooouuuuncaaaaaaeeeeiiiiooooouuuunc'
  );
END
$$;

-- `LIKE '%…%'` sobre el texto plegado de todos los mensajes, sin recorrer la tabla entera.
CREATE INDEX IF NOT EXISTS "whatsapp_messages_body_search_idx"
  ON "whatsapp_messages" USING gin (andes_search_fold("body") gin_trgm_ops);
