-- CreateTable
CREATE TABLE "competitor_seasons" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "from_month_day" TEXT NOT NULL,
    "to_month_day" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "competitor_seasons_pkey" PRIMARY KEY ("id")
);

-- Períodos por defecto para Mendoza (editables desde Configurar alertas).
INSERT INTO "competitor_seasons" ("id", "label", "from_month_day", "to_month_day") VALUES
  ('season_default_newyear', 'Navidad / Año Nuevo', '12-24', '01-02'),
  ('season_default_vendimia', 'Vendimia', '02-20', '03-10'),
  ('season_default_winter', 'Vacaciones de invierno', '07-06', '07-19');
