import { describe, it, expect } from "vitest";
import { airportDeliveryFees, buildTemplateVariables, cardSurcharge, hotelDeliveryFees, type TemplateValueInputs } from "@/lib/whatsapp/template-values";
import type { LocationCatalog } from "@/lib/location-fees";

const nbsp = (s: string | null | undefined) => s?.replace(/\s/g, " ");

const catalog: LocationCatalog = {
  places: [
    { id: 4, name: "Oficina Mendoza Ciudad", ordering: 1 },
    { id: 6, name: "Hotel en Ciudad de Mendoza Camioneta", ordering: 4 },
    { id: 9, name: "Hotel en Ciudad de Mendoza Auto", ordering: 5 },
    { id: 1, name: "Aeropuerto Mendoza Auto", ordering: 2 },
    { id: 7, name: "Aeropuerto Mendoza Camioneta", ordering: 3 },
  ],
  fees: [
    { id: 8, fromPlaceId: 9, toPlaceId: 4, daily: false, cost: 27500, taxPercent: 0, invert: true, anyOneway: false, losOverride: [] },
    { id: 10, fromPlaceId: 6, toPlaceId: 4, daily: false, cost: 33000, taxPercent: 0, invert: true, anyOneway: false, losOverride: [] },
    // Como en la web: oficina → aeropuerto (auto) y aeropuerto → oficina (camioneta), ambas invertibles.
    { id: 4, fromPlaceId: 4, toPlaceId: 1, daily: false, cost: 27500, taxPercent: 0, invert: true, anyOneway: false, losOverride: [] },
    { id: 6, fromPlaceId: 7, toPlaceId: 4, daily: false, cost: 33000, taxPercent: 0, invert: true, anyOneway: false, losOverride: [] },
    // Aeropuerto ↔ aeropuerto (ida y vuelta) no es un tramo desde la oficina: no cuenta.
    { id: 1, fromPlaceId: 1, toPlaceId: 1, daily: false, cost: 55000, taxPercent: 0, invert: true, anyOneway: false, losOverride: [] },
  ],
  carPlaces: [],
};

// 15 de diciembre a 31 de diciembre, +20% para el modelo 26 (segundos dentro del año).
const DAY = 86400;
const season = { fromSeconds: 348 * DAY, toSeconds: 364 * DAY, year: null, diffPercent: 20, carIds: [26] };

const base: TemplateValueInputs = {
  conditions: {
    kmPerDay: 200,
    extraKmRate: 150,
    extraHourPercent: 10,
    kmPackPrice: 20000,
    kmPackPriceTruck: 35000,
    deductibles: { deductible: 600000, deductibleReduced: 300000, deductibleTruck: null, deductibleReducedTruck: null },
  },
  vehicles: [
    { brand: "Volkswagen", model: "Polo 1.0 Automático 2026", dailyRate: 85000, wpCarId: 26 },
    { brand: "Fiat", model: "Cronos Full", dailyRate: null, wpCarId: 4 },
    { brand: "Fiat", model: "Cronos Full", dailyRate: 85000, wpCarId: 4 },
  ],
  seasonRows: [season],
  catalog,
  wpMethods: [{ name: "Tarjeta de crédito (Stripe)", active: true, priceAdjustmentValue: null, priceAdjustmentUnit: null }],
  priceDate: "2026-12-05",
  now: new Date("2026-12-05T15:00:00Z"),
};

const value = (vars: ReturnType<typeof buildTemplateVariables>, key: string) => vars.find((v) => v.key === key);

describe("buildTemplateVariables", () => {
  it("descuentos (v156): transferencia de la web, efectivo de Medios de pago y tramos de alquiler largo", () => {
    const vars = buildTemplateVariables({
      ...base,
      wpMethods: [
        ...base.wpMethods,
        { name: "Transferencia Argentina", active: true, priceAdjustmentValue: -5, priceAdjustmentUnit: "percent" },
        { name: "Cripto", active: true, priceAdjustmentValue: -5, priceAdjustmentUnit: "percent" },
      ],
      cashDiscount: { name: "Efectivo", percent: 10 },
      longRentalTiers: [
        { overDays: 7, percent: 10 },
        { overDays: 15, percent: 15 },
      ],
    });
    expect(value(vars, "descuento_transferencia")).toMatchObject({ value: "5%", amount: 5, label: "Descuento con Transferencia Argentina o Cripto (web)" });
    expect(value(vars, "descuento_efectivo")?.value).toBe("10%");
    expect(value(vars, "descuento_alquiler_largo")).toMatchObject({ value: "10 % más de 7 días, 15 % más de 15 días", amount: null });
    const empty = buildTemplateVariables(base);
    expect(value(empty, "descuento_transferencia")?.value).toBeNull();
    expect(value(empty, "descuento_efectivo")?.missingReason).toContain("Medios de pago");
  });

  it("un precio por modelo, con la tarifa de lista de ese día", () => {
    const vars = buildTemplateVariables(base);
    expect(nbsp(value(vars, "precio:polo")?.value)).toBe("$ 85.000");
    // Una unidad sin tarifa no tapa a otra del mismo modelo que sí la tiene.
    expect(value(vars, "precio:cronos_full")?.amount).toBe(85000);
  });

  it("aplica la temporada del día de la consulta", () => {
    const vars = buildTemplateVariables({ ...base, priceDate: "2026-12-20" });
    expect(value(vars, "precio:polo")?.amount).toBe(102000);
    expect(value(vars, "precio:cronos_full")?.amount).toBe(85000);
  });

  it("más allá del horizonte no hay precio (no se usa la tarifa de hoy)", () => {
    const polo = value(buildTemplateVariables({ ...base, priceDate: "2027-03-01" }), "precio:polo");
    expect(polo?.value).toBeNull();
    expect(polo?.missingReason).toMatch(/sin precio confirmado/);
  });

  it("condiciones: franquicia de camionetas cae a la de autos, pack y hotel separados", () => {
    const vars = buildTemplateVariables(base);
    expect(nbsp(value(vars, "franquicia")?.value)).toBe("$ 600.000");
    expect(value(vars, "franquicia:camioneta")?.amount).toBe(600000);
    expect(nbsp(value(vars, "pack_km")?.value)).toBe("$ 20.000 en autos y $ 35.000 en camionetas");
    expect(value(vars, "pack_km")?.amount).toBeNull();
    expect(value(vars, "pack_km:camioneta")?.amount).toBe(35000);
    expect(value(vars, "km_incluidos")?.value).toBe("200");
    expect(value(vars, "hora_extra")?.value).toBe("10%");
    expect(value(vars, "recargo_tarjeta")?.value).toBe("0%");
    expect(nbsp(value(vars, "entrega_hotel")?.value)).toBe("$ 27.500 en autos y $ 33.000 en camionetas");
    expect(nbsp(value(vars, "entrega_aeropuerto")?.value)).toBe("$ 27.500 en autos y $ 33.000 en camionetas");
    expect(value(vars, "entrega_aeropuerto:camioneta")?.amount).toBe(33000);
  });

  it("sin condiciones cargadas, quedan sin valor con el motivo", () => {
    const vars = buildTemplateVariables({ ...base, conditions: null, wpMethods: [], catalog: { places: [], fees: [], carPlaces: [] } });
    expect(value(vars, "franquicia")?.value).toBeNull();
    expect(value(vars, "km_incluidos")?.missingReason).toMatch(/Configuración/);
    expect(value(vars, "recargo_tarjeta")?.value).toBeNull();
    expect(value(vars, "entrega_hotel:auto")?.value).toBeNull();
    expect(value(vars, "entrega_aeropuerto:auto")?.missingReason).toMatch(/aeropuerto/);
  });
});

describe("hotelDeliveryFees / cardSurcharge", () => {
  it("hotel ↔ oficina, un tramo", () => {
    expect(hotelDeliveryFees(catalog)).toEqual({ car: 27500, truck: 33000 });
  });

  it("aeropuerto ↔ oficina, un tramo, en cualquiera de los dos sentidos cargados", () => {
    expect(airportDeliveryFees(catalog)).toEqual({ car: 27500, truck: 33000 });
  });

  it("toma el mayor recargo de los medios con tarjeta activos", () => {
    expect(
      cardSurcharge([
        { name: "Transferencia", active: true, priceAdjustmentValue: -5, priceAdjustmentUnit: "percent" },
        { name: "Tarjeta de débito", active: true, priceAdjustmentValue: 3, priceAdjustmentUnit: "percent" },
        { name: "Tarjeta de crédito", active: false, priceAdjustmentValue: 10, priceAdjustmentUnit: "percent" },
      ])?.text,
    ).toBe("3%");
    expect(cardSurcharge([{ name: "Efectivo", active: true, priceAdjustmentValue: null, priceAdjustmentUnit: null }])).toBeNull();
  });
});
