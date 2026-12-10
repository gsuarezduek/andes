-- v175: pasa las etiquetas viejas al esquema nuevo con la tabla de
-- equivalencias aprobada por el dueño. El respaldo quedó en
-- whatsapp_labels_backup_v175 (migración anterior) y las columnas viejas no se
-- borran. Va aparte porque usa valores de enum agregados en la anterior.

-- Cortesía pasó a "Otro"; el dato de que era solo un "gracias" se conserva.
UPDATE "whatsapp_conversations" c
SET "courtesy_only" = true
FROM "whatsapp_labels_backup_v175" b
WHERE b."id" = c."id" AND b."category" = 'courtesy';

-- Estado, en este orden: Confirmado, A confirmar, Perdido, Cotizado, Nuevo.
WITH flags AS (
  SELECT
    c."id",
    (c."confirmed_at" IS NOT NULL OR EXISTS (
      SELECT 1 FROM "rentals" r
      WHERE r."id" = c."rental_id"
        AND (r."status" IN ('active', 'finished') OR (r."status" = 'reserved' AND r."booking_confirmed"))
    )) AS confirmed,
    (c."pending_confirmation_at" IS NOT NULL) AS to_confirm,
    (EXISTS (SELECT 1 FROM "whatsapp_inquiries" i WHERE i."conversation_id" = c."id" AND i."lost_at" IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1 FROM "whatsapp_inquiries" i
        WHERE i."conversation_id" = c."id" AND i."lost_at" IS NULL AND i."won_at" IS NULL
      )) AS lost,
    (c."follow_up_at" IS NOT NULL
      OR EXISTS (SELECT 1 FROM "rental_quotes" q WHERE q."conversation_id" = c."id" AND NOT q."is_test")
      -- Un mensaje nuestro (bot, equipo o teléfono) con un monto: le mandamos precio.
      OR EXISTS (
        SELECT 1 FROM "whatsapp_messages" m
        WHERE m."conversation_id" = c."id" AND m."direction" = 'out'
          AND m."body" ~* '(\$|u\$s|usd|ars)\s?\d|\d[\d.,]*\s?(pesos|d[oó]lares)'
      )) AS quoted
  FROM "whatsapp_conversations" c
)
UPDATE "whatsapp_conversations" c
SET "status" = (CASE
      WHEN f.confirmed THEN 'confirmed'
      WHEN f.to_confirm THEN 'to_confirm'
      WHEN f.lost THEN 'lost'
      WHEN f.quoted THEN 'quoted'
      ELSE 'new'
    END)::"WhatsAppChatStatus",
    "status_changed_at" = CASE
      WHEN f.confirmed OR f.to_confirm OR f.lost OR f.quoted THEN CURRENT_TIMESTAMP
      ELSE NULL
    END
FROM flags f
WHERE f."id" = c."id";

-- Fuente: "Directo" con una reserva anterior al chat → "Cliente repetido".
-- Mismas formas de escribir el teléfono que phoneDigitForms (src/lib/whatsapp/phone.ts).
CREATE FUNCTION "andes_tmp_phone_forms"(e164 TEXT) RETURNS TEXT[] AS $$
DECLARE
  digits TEXT := regexp_replace(e164, '\D', '', 'g');
  national TEXT := substring(regexp_replace(e164, '\D', '', 'g') FROM '^549?(\d{10})$');
  forms TEXT[] := ARRAY[digits, '00' || digits];
  prefix TEXT;
  area INT;
  with15 TEXT;
BEGIN
  IF national IS NOT NULL THEN
    FOREACH prefix IN ARRAY ARRAY['', '0', '9', '54', '549'] LOOP
      forms := forms || (prefix || national);
    END LOOP;
    FOR area IN 2..4 LOOP
      with15 := left(national, area) || '15' || substr(national, area + 1);
      FOREACH prefix IN ARRAY ARRAY['', '0', '54', '549'] LOOP
        forms := forms || (prefix || with15);
      END LOOP;
    END LOOP;
  END IF;
  RETURN forms;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

UPDATE "whatsapp_conversations" c
SET "source" = 'repeat_customer'
WHERE c."source" IS NULL
  AND EXISTS (
    SELECT 1 FROM "rentals" r
    WHERE r."status" IN ('active', 'finished')
      AND r."start_at" < c."created_at"
      AND regexp_replace(COALESCE(r."client_phone", ''), '[^0-9]', '', 'g') = ANY ("andes_tmp_phone_forms"(c."phone_e164"))
  );

DROP FUNCTION "andes_tmp_phone_forms"(TEXT);
