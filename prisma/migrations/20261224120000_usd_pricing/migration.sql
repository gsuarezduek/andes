-- CreateTable
CREATE TABLE "pricing_model_prices" (
    "wp_car_id" INTEGER NOT NULL,
    "low_base" INTEGER,
    "low_special" INTEGER,
    "high_base" INTEGER,
    "high_special" INTEGER,
    "updated_by_name" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_model_prices_pkey" PRIMARY KEY ("wp_car_id")
);

-- CreateTable
CREATE TABLE "pricing_years" (
    "year" INTEGER NOT NULL,
    "high_months" INTEGER[],
    "updated_by_name" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_years_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "pricing_special_days" (
    "date" DATE NOT NULL,
    "label" TEXT,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_special_days_pkey" PRIMARY KEY ("date")
);

-- CreateTable
CREATE TABLE "pricing_fx_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "mode" TEXT NOT NULL DEFAULT 'auto',
    "manual_rate" DECIMAL(12,2),
    "manual_set_by_name" TEXT,
    "manual_set_at" TIMESTAMP(3),
    "last_checked_at" TIMESTAMP(3),
    "last_error" TEXT,

    CONSTRAINT "pricing_fx_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_fx_rates" (
    "id" TEXT NOT NULL,
    "rate" DECIMAL(12,2) NOT NULL,
    "source" TEXT NOT NULL,
    "created_by_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_fx_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pricing_edits" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "author_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pricing_edits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pricing_fx_rates_created_at_idx" ON "pricing_fx_rates"("created_at");

-- CreateIndex
CREATE INDEX "pricing_edits_created_at_idx" ON "pricing_edits"("created_at");


-- Borrador del dueño (v267): temporada alta en enero, febrero, marzo, julio,
-- octubre, noviembre y diciembre; baja en abril, mayo, junio, agosto y
-- septiembre.
INSERT INTO "pricing_years" ("year", "high_months", "updated_by_name", "updated_at") VALUES
  (2026, ARRAY[1,2,3,7,10,11,12], 'Andes (borrador)', now() AT TIME ZONE 'UTC'),
  (2027, ARRAY[1,2,3,7,10,11,12], 'Andes (borrador)', now() AT TIME ZONE 'UTC');

-- Fines de semana largos: las fechas festivas que la web tenía como
-- temporada (VikRentCar, 21/12/2026). Borrador para revisar en la pantalla.
INSERT INTO "pricing_special_days" ("date", "label", "created_by_name", "created_at")
SELECT d::date, r.label, 'Andes (borrador)', now() AT TIME ZONE 'UTC'
FROM (VALUES
  (DATE '2026-12-23', DATE '2026-12-27', 'Navidad'),
  (DATE '2026-12-28', DATE '2026-12-29', 'Fin de año'),
  (DATE '2026-12-30', DATE '2027-01-03', 'Año Nuevo'),
  (DATE '2027-02-05', DATE '2027-02-09', 'Carnaval'),
  (DATE '2027-03-04', DATE '2027-03-07', 'Vendimia'),
  (DATE '2027-03-24', DATE '2027-03-28', 'Semana Santa'),
  (DATE '2027-04-02', DATE '2027-04-04', 'Malvinas'),
  (DATE '2027-07-09', DATE '2027-07-11', 'Independencia'),
  (DATE '2027-12-23', DATE '2027-12-27', 'Navidad'),
  (DATE '2027-12-28', DATE '2028-01-02', 'Año Nuevo')
) AS r(from_date, to_date, label)
CROSS JOIN LATERAL generate_series(r.from_date, r.to_date, INTERVAL '1 day') AS d;

INSERT INTO "pricing_fx_settings" ("id", "mode") VALUES (1, 'auto');

INSERT INTO "pricing_edits" ("id", "kind", "summary", "author_name", "created_at") VALUES
  ('v267-draft', 'months', 'Borrador: alta en ene, feb, mar, jul, oct, nov y dic de 2026 y 2027, y los fines de semana largos que tenía la web.', 'Andes (borrador)', now() AT TIME ZONE 'UTC');
