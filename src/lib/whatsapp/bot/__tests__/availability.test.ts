import { describe, it, expect } from "vitest";
import { secondsIntoYear } from "@/lib/sync/rates";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import {
  parseAvailabilityRange,
  filterAvailableVehicles,
  isPriceConfirmedForDate,
  estimateBotQuote,
  MAX_AVAILABILITY_RANGE_DAYS,
  MAX_AVAILABILITY_HORIZON_DAYS,
  MAX_PRICE_HORIZON_DAYS,
  type AvailabilityVehicle,
} from "@/lib/whatsapp/bot/availability";

const NOW = new Date("2026-09-07T15:00:00Z"); // mediodía en Mendoza

describe("parseAvailabilityRange", () => {
  it("acepta un rango válido y devuelve instantes UTC", () => {
    const result = parseAvailabilityRange("2026-09-10", "2026-09-15", NOW);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.range.startUtc < result.range.endUtc).toBe(true);
    }
  });

  it("rechaza fechas inválidas", () => {
    const result = parseAvailabilityRange("no-es-una-fecha", "2026-09-15", NOW);
    expect(result.ok).toBe(false);
  });

  it("rechaza un rango invertido", () => {
    const result = parseAvailabilityRange("2026-09-15", "2026-09-10", NOW);
    expect(result.ok).toBe(false);
  });

  it("rechaza una fecha de retiro en el pasado", () => {
    const result = parseAvailabilityRange("2026-09-01", "2026-09-05", NOW);
    expect(result.ok).toBe(false);
  });

  it("acepta hoy mismo como fecha de retiro", () => {
    const result = parseAvailabilityRange("2026-09-07", "2026-09-08", NOW);
    expect(result.ok).toBe(true);
  });

  it(`rechaza un rango de más de ${MAX_AVAILABILITY_RANGE_DAYS} días`, () => {
    const result = parseAvailabilityRange("2026-09-10", "2026-12-10", NOW);
    expect(result.ok).toBe(false);
  });

  it(`rechaza un retiro a más de ${MAX_AVAILABILITY_HORIZON_DAYS} días`, () => {
    const result = parseAvailabilityRange("2027-06-01", "2027-06-05", NOW);
    expect(result.ok).toBe(false);
  });
});

describe("filterAvailableVehicles", () => {
  const range = { startUtc: new Date("2026-09-10T03:00:00Z"), endUtc: new Date("2026-09-15T02:59:00Z") };
  const vehicles: AvailabilityVehicle[] = [
    { id: "v1", brand: "Fiat", model: "Cronos", name: null, dailyRate: 80000 },
    { id: "v2", brand: "Toyota", model: "Hilux", name: "La camioneta", dailyRate: 150000 },
  ];

  it("devuelve todos los vehículos sin reservas que se solapen", () => {
    const result = filterAvailableVehicles(vehicles, [], range);
    expect(result).toHaveLength(2);
  });

  it("excluye un vehículo con una reserva que se solapa", () => {
    const result = filterAvailableVehicles(
      vehicles,
      [{ vehicleId: "v1", startAt: new Date("2026-09-12T00:00:00Z"), endAt: new Date("2026-09-13T00:00:00Z") }],
      range,
    );
    expect(result.map((v) => v.id)).toEqual(["v2"]);
  });

  it("no excluye un vehículo con una reserva fuera del rango", () => {
    const result = filterAvailableVehicles(
      vehicles,
      [{ vehicleId: "v1", startAt: new Date("2026-08-01T00:00:00Z"), endAt: new Date("2026-08-05T00:00:00Z") }],
      range,
    );
    expect(result).toHaveLength(2);
  });

  it("ignora reservas sin vehículo asignado", () => {
    const result = filterAvailableVehicles(
      vehicles,
      [{ vehicleId: null, startAt: new Date("2026-09-12T00:00:00Z"), endAt: new Date("2026-09-13T00:00:00Z") }],
      range,
    );
    expect(result).toHaveLength(2);
  });
});

describe("isPriceConfirmedForDate", () => {
  it("un retiro hoy mismo está dentro de la ventana", () => {
    expect(isPriceConfirmedForDate(new Date("2026-09-07T03:00:00Z"), NOW)).toBe(true);
  });

  it(`un retiro a ${MAX_PRICE_HORIZON_DAYS} días está dentro de la ventana (borde inclusive)`, () => {
    const startUtc = new Date(new Date("2026-09-07T00:00:00-03:00").getTime() + MAX_PRICE_HORIZON_DAYS * 24 * 60 * 60 * 1000);
    expect(isPriceConfirmedForDate(startUtc, NOW)).toBe(true);
  });

  it(`un retiro a más de ${MAX_PRICE_HORIZON_DAYS} días queda sin precio confirmado`, () => {
    const startUtc = new Date(
      new Date("2026-09-07T00:00:00-03:00").getTime() + (MAX_PRICE_HORIZON_DAYS + 1) * 24 * 60 * 60 * 1000,
    );
    expect(isPriceConfirmedForDate(startUtc, NOW)).toBe(false);
  });
});

describe("estimateBotQuote (mismo cálculo que el presupuestador del Calendario)", () => {
  const sec = (day: string) => secondsIntoYear(mendozaWallTimeToUtc(`${day}T12:00`)).seconds;
  // Fin de semana largo 14–16/11 con +20% para el modelo 5.
  const LONG_WEEKEND = { fromSeconds: sec("2026-11-14"), toSeconds: sec("2026-11-16"), year: 2026, diffPercent: 20, carIds: [5] };
  const base = { dailyRate: 80000, wpCarId: 5, now: NOW };

  it("sin temporadas cobra la tarifa por cada noche", () => {
    const q = estimateBotQuote({ ...base, seasonRows: [], startDate: "2026-11-10", endDate: "2026-11-13" });
    expect(q).toEqual({
      listTotal: 240000,
      days: 3,
      extraHours: 0,
      extraHoursCost: 0,
      includedKm: null,
      listPricePerDay: 80000,
      longRentalDiscount: null,
      prices: [{ paymentMethods: "con cualquier medio de pago", total: 240000, pricePerDay: 80000, paymentDiscountPercent: null }],
    });
  });

  it("aplica el aumento solo a los días que caen en la temporada", () => {
    // Se cobran 13, 14 y 15: 80.000 + 96.000 + 96.000.
    const q = estimateBotQuote({ ...base, seasonRows: [LONG_WEEKEND], startDate: "2026-11-13", endDate: "2026-11-16" });
    expect(q).toEqual({
      listTotal: 272000,
      days: 3,
      extraHours: 0,
      extraHoursCost: 0,
      includedKm: null,
      listPricePerDay: 90667,
      longRentalDiscount: null,
      prices: [{ paymentMethods: "con cualquier medio de pago", total: 272000, pricePerDay: 90667, paymentDiscountPercent: null }],
    });
  });

  it("con descuento por medio de pago, da el precio con descuento y el de lista para el resto", () => {
    const q = estimateBotQuote({
      ...base,
      seasonRows: [],
      startDate: "2026-11-10",
      endDate: "2026-11-13",
      priceAdjustments: [
        { name: "Transferencia Argentina", value: -5, unit: "percent" },
        { name: "Cripto", value: -5, unit: "percent" },
      ],
    });
    expect(q).toEqual({
      listTotal: 240000,
      days: 3,
      extraHours: 0,
      extraHoursCost: 0,
      includedKm: null,
      listPricePerDay: 80000,
      longRentalDiscount: null,
      prices: [
        { paymentMethods: "con Transferencia Argentina o Cripto (−5 %)", total: 228000, pricePerDay: 76000, paymentDiscountPercent: 5 },
        { paymentMethods: "con otros medios de pago", total: 240000, pricePerDay: 80000, paymentDiscountPercent: null },
      ],
    });
  });

  it("con alquiler largo, descuenta el tramo y después el % del medio de pago, como la web (v222)", () => {
    const q = estimateBotQuote({
      ...base,
      seasonRows: [],
      startDate: "2026-11-10",
      endDate: "2026-11-18",
      priceAdjustments: [{ name: "Transferencia Argentina", value: -5, unit: "percent" }],
      longRentalTiers: [
        { fromDays: 8, percent: 10 },
        { fromDays: 16, percent: 15 },
      ],
    });
    // 8 días × 80.000 = 640.000 de lista; −10 % = 576.000 y, con transferencia, −5 % más = 547.200.
    expect(q?.listTotal).toBe(640000);
    expect(q?.longRentalDiscount).toEqual({ fromDays: 8, percent: 10 });
    expect(q?.prices.map((p) => [p.total, p.pricePerDay, p.paymentDiscountPercent])).toEqual([
      [547200, 68400, 5],
      [576000, 72000, null],
    ]);
  });

  it("no aplica una temporada de otro modelo", () => {
    const q = estimateBotQuote({ ...base, wpCarId: 8, seasonRows: [LONG_WEEKEND], startDate: "2026-11-13", endDate: "2026-11-16" });
    expect(q?.listTotal).toBe(240000);
  });

  it("des-aplica la temporada de hoy para reconstruir la tarifa base", () => {
    // Hoy (7/9) hay +10%: dailyRate 88.000 → base 80.000 para fechas sin temporada.
    const today = { fromSeconds: sec("2026-09-01"), toSeconds: sec("2026-09-10"), year: 2026, diffPercent: 10, carIds: [5] };
    const q = estimateBotQuote({ ...base, dailyRate: 88000, seasonRows: [today], startDate: "2026-11-10", endDate: "2026-11-12" });
    expect(q?.listTotal).toBe(160000);
  });

  it("retiro y devolución el mismo día cobran 1 día", () => {
    const q = estimateBotQuote({ ...base, seasonRows: [LONG_WEEKEND], startDate: "2026-11-14", endDate: "2026-11-14" });
    expect(q).toEqual({
      listTotal: 96000,
      days: 1,
      extraHours: 0,
      extraHoursCost: 0,
      includedKm: null,
      listPricePerDay: 96000,
      longRentalDiscount: null,
      prices: [{ paymentMethods: "con cualquier medio de pago", total: 96000, pricePerDay: 96000, paymentDiscountPercent: null }],
    });
  });

  describe("con horarios: horas extra o día extra (v264)", () => {
    // Fixture del Cronos 1.3 Automático: tarifa base 110.000 y +5 % del 1 al 4/1
    // → 115.500 el 3 y el 4, 110.000 el 5 y el 6.
    const JAN = { fromSeconds: sec("2027-01-01"), toSeconds: sec("2027-01-04"), year: 2027, diffPercent: 5, carIds: [5] };
    const cronos = {
      dailyRate: 110000,
      wpCarId: 5,
      now: NOW,
      seasonRows: [JAN],
      startDate: "2027-01-03",
      endDate: "2027-01-05",
      pickupTime: "09:00",
      extraHourPercent: 20,
      kmPerDay: 200,
      priceAdjustments: [
        { name: "Transferencia Argentina", value: -5, unit: "percent" as const },
        { name: "Cripto", value: -5, unit: "percent" as const },
        { name: "PayPal", value: 5, unit: "percent" as const },
      ],
    };

    it("devolución a la misma hora: 2 días, sin horas extra", () => {
      const q = estimateBotQuote({ ...cronos, returnTime: "09:00" });
      expect(q).toMatchObject({ days: 2, extraHours: 0, extraHoursCost: 0, listTotal: 231000, includedKm: 400 });
    });

    it("3 horas extra: 2 días + 60 % de la tarifa del día de la devolución", () => {
      const q = estimateBotQuote({ ...cronos, returnTime: "12:00" });
      // 231.000 + 3 × 20 % × 110.000 (tarifa del 5/1) = 297.000.
      expect(q).toMatchObject({ days: 2, extraHours: 3, extraHoursCost: 66000, listTotal: 297000, includedKm: 400 });
      // El ajuste del medio de pago va sobre el alquiler con las horas extra.
      expect(q?.prices.map((p) => p.total)).toEqual([282150, 297000, 311850]);
    });

    it("una hora empezada se cobra entera", () => {
      const q = estimateBotQuote({ ...cronos, returnTime: "10:30" });
      expect(q).toMatchObject({ days: 2, extraHours: 2, extraHoursCost: 44000, listTotal: 275000 });
    });

    it("8 horas extra pasan el tope: 3 días completos, igual que devolver el 6/1 a las 09:00", () => {
      const q = estimateBotQuote({ ...cronos, returnTime: "17:00" });
      expect(q).toMatchObject({ days: 3, extraHours: 0, extraHoursCost: 0, listTotal: 341000, includedKm: 600 });
      const sixth = estimateBotQuote({ ...cronos, endDate: "2027-01-06", returnTime: "09:00" });
      expect(sixth?.listTotal).toBe(341000);
      expect(q?.prices).toEqual(sixth?.prices);
    });

    it("5 horas con el 20 % ya son un día; con el 25 % el tope baja a 4", () => {
      expect(estimateBotQuote({ ...cronos, returnTime: "14:00" })).toMatchObject({ days: 3, extraHours: 0 });
      expect(estimateBotQuote({ ...cronos, returnTime: "13:00" })).toMatchObject({ days: 2, extraHours: 4 });
      expect(estimateBotQuote({ ...cronos, returnTime: "13:00", extraHourPercent: 25 })).toMatchObject({ days: 3, extraHours: 0 });
    });

    it("sin % de hora extra configurado, el resto se cobra como un día más", () => {
      const q = estimateBotQuote({ ...cronos, returnTime: "12:00", extraHourPercent: null });
      expect(q).toMatchObject({ days: 3, extraHours: 0, listTotal: 341000 });
    });
  });

  it("sin tarifa no cotiza", () => {
    expect(estimateBotQuote({ ...base, dailyRate: null, seasonRows: [], startDate: "2026-11-10", endDate: "2026-11-12" })).toBeNull();
  });
});
