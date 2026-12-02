-- AlterTable
ALTER TABLE "competitors" ADD COLUMN     "ordering" INTEGER NOT NULL DEFAULT 0;

-- Orden inicial = alfabético (como se veía hasta ahora).
UPDATE "competitors" c
SET "ordering" = s.rn
FROM (SELECT "id", ROW_NUMBER() OVER (ORDER BY "name") AS rn FROM "competitors") s
WHERE c."id" = s."id";
