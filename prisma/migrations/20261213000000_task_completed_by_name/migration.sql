-- Nombre congelado de quien completó la tarea (regla v34): sobrevive a que
-- se borre o renombre el usuario. Se completa para las tareas ya hechas.
ALTER TABLE "tasks" ADD COLUMN "completed_by_name" TEXT;

UPDATE "tasks" t
SET "completed_by_name" = u."name"
FROM "users" u
WHERE t."completed_by_id" = u."id" AND t."completed_by_name" IS NULL;
