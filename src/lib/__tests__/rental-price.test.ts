import { describe, expect, it } from "vitest";
import {
  estimateRent,
  extrasForVehicle,
  optionalDiscountLines,
  parseExtraChoices,
  paymentDiscountLines,
  resolveExtras,
  type WebExtra,
} from "@/lib/rental-price";
import { mendozaWallTimeToUtc } from "@/lib/datetime";

const CATALOG: WebExtra[] = [
  { wpId: 1, name: "200km autos", cost: 20000, perDay: false, hasMany: true },
  { wpId: 2, name: "200km camionetas", cost: 35000, perDay: false, hasMany: true },
  { wpId: 3, name: "Mejora de Seguro", cost: 8000, perDay: true, hasMany: false },
  { wpId: 4, name: "Silla de bebé", cost: 5000, perDay: true, hasMany: true },
];

const at = (s: string) => mendozaWallTimeToUtc(s);

describe("extrasForVehicle", () => {
  it("deja solo el pack de km del tipo del vehículo", () => {
    expect(extrasForVehicle(CATALOG, false).map((o) => o.wpId)).toEqual([1, 3, 4]);
    expect(extrasForVehicle(CATALOG, true).map((o) => o.wpId)).toEqual([2, 3, 4]);
  });

  it("sin auto elegido muestra todos", () => {
    expect(extrasForVehicle(CATALOG, null)).toHaveLength(4);
  });
});

describe("resolveExtras", () => {
  it("separa la mejora de seguro (flag), los packs de km y el resto (accesorios), por día y por cantidad", () => {
    const r = resolveExtras(
      [
        { wpId: 1, qty: 2 },
        { wpId: 3, qty: 1 },
        { wpId: 4, qty: 1 },
      ],
      CATALOG,
      3,
    );
    expect(r).toEqual({
      accessoriesDesc: "Silla de bebé",
      accessoriesAmount: 15000,
      insuranceUpgrade: true,
      kmPacks: 2,
      kmPackPrice: 20000,
      total: 40000 + 24000 + 15000,
    });
  });

  it("ignora ids desconocidos, cantidades en cero y repetidos; tope de cantidad", () => {
    const r = resolveExtras(
      [
        { wpId: 99, qty: 1 },
        { wpId: 4, qty: 0 },
        { wpId: 1, qty: 50 },
        { wpId: 1, qty: 1 },
      ],
      CATALOG,
      2,
    );
    expect(r.accessoriesDesc).toBeNull();
    expect(r.kmPacks).toBe(20);
    expect(r.total).toBe(400000);
  });

  it("un opcional que no admite varios cuenta una vez", () => {
    expect(resolveExtras([{ wpId: 3, qty: 4 }], CATALOG, 1).total).toBe(8000);
  });

  it("sin extras", () => {
    expect(resolveExtras([], CATALOG, 3)).toEqual({
      accessoriesDesc: null,
      accessoriesAmount: null,
      insuranceUpgrade: false,
      kmPacks: null,
      kmPackPrice: null,
      total: 0,
    });
  });
});

describe("resolveExtras — permiso de cruce a Chile (v247)", () => {
  const chile: WebExtra = { wpId: 7, name: "Permiso cruce a Chile", cost: 1, perDay: false, hasMany: false };

  it("vale un día de alquiler, aunque VikRentCar lo tenga con costo 1", () => {
    const r = resolveExtras([{ wpId: 7, qty: 1 }], [...CATALOG, chile], 5, 90000);
    expect(r.accessoriesDesc).toBe("Permiso cruce a Chile");
    expect(r.accessoriesAmount).toBe(90000);
    expect(r.total).toBe(90000);
  });

  it("sin alquiler cargado no suma", () => {
    expect(resolveExtras([{ wpId: 7, qty: 1 }], [chile], 5).total).toBe(0);
  });
});

describe("parseExtraChoices", () => {
  it("lee el JSON del formulario y descarta lo inválido", () => {
    expect(parseExtraChoices('[{"wpId":1,"qty":2},{"wpId":"x","qty":1},{"wpId":3,"qty":0}]')).toEqual([
      { wpId: 1, qty: 2 },
    ]);
    expect(parseExtraChoices("no json")).toEqual([]);
    expect(parseExtraChoices(null)).toEqual([]);
  });
});

describe("estimateRent", () => {
  const base = {
    wpCarId: 5,
    seasonRows: [],
    now: at("2027-03-01T10:00"),
    extraHourPercent: 10,
    longRentalTiers: [{ fromDays: 8, percent: 10 }],
  };

  it("días × tarifa, a la misma hora", () => {
    const r = estimateRent({ ...base, dailyRate: 50000, startAt: at("2027-03-10T10:00"), endAt: at("2027-03-13T10:00") });
    expect(r).toEqual({ days: 3, listRent: 150000, rent: 150000, longRental: null, hasSeason: false });
  });

  it("aplica el descuento por alquiler largo", () => {
    const r = estimateRent({ ...base, dailyRate: 50000, startAt: at("2027-03-10T10:00"), endAt: at("2027-03-18T10:00") });
    expect(r?.listRent).toBe(400000);
    expect(r?.rent).toBe(360000);
    expect(r?.longRental?.percent).toBe(10);
  });

  it("horas extra como % de la tarifa", () => {
    const r = estimateRent({ ...base, dailyRate: 50000, startAt: at("2027-03-10T10:00"), endAt: at("2027-03-12T12:00") });
    expect(r?.listRent).toBe(100000 + 50000 * 0.1 * 2);
    expect(r?.days).toBe(3);
  });

  it("aplica la temporada de cada día", () => {
    // Del 11 al 20 de marzo (+20 %) para el modelo 5: segundos dentro del año.
    const seasonRows = [{ fromSeconds: 69 * 86400, toSeconds: 78 * 86400, year: null, diffPercent: 20, carIds: [5] }];
    const r = estimateRent({ ...base, seasonRows, dailyRate: 50000, startAt: at("2027-03-10T10:00"), endAt: at("2027-03-12T10:00") });
    expect(r?.listRent).toBe(50000 + 60000);
    expect(r?.hasSeason).toBe(true);
  });

  it("sin tarifa o con fechas invertidas no sugiere nada", () => {
    expect(estimateRent({ ...base, dailyRate: null, startAt: at("2027-03-10T10:00"), endAt: at("2027-03-12T10:00") })).toBeNull();
    expect(estimateRent({ ...base, dailyRate: 1, startAt: at("2027-03-12T10:00"), endAt: at("2027-03-10T10:00") })).toBeNull();
  });
});

describe("paymentDiscountLines", () => {
  const adjustments = [
    { name: "Transferencia", value: -5, unit: "percent" as const },
    { name: "Cripto", value: -5, unit: "percent" as const },
    { name: "Tarjeta", value: 3, unit: "percent" as const },
  ];

  it("agrupa los medios con el mismo descuento y lo aplica sobre todo el total", () => {
    // Alquiler con −10 % por alquiler largo (360.000) + 50.000 de traslado y extras:
    // el −5 % va sobre ese total, como la web (v222).
    expect(paymentDiscountLines({ total: 410000, adjustments })).toEqual([
      { methods: ["Transferencia", "Cripto"], label: "−5 %", total: 389500 },
    ]);
  });

  it("sin descuentos, nada", () => {
    expect(paymentDiscountLines({ total: 1000, adjustments: [] })).toEqual([]);
  });
});

describe("optionalDiscountLines", () => {
  it("total con el descuento opcional de cada medio (Efectivo −10 %)", () => {
    expect(optionalDiscountLines(873000, [{ name: "Efectivo", percent: 10 }])).toEqual([
      { methods: ["Efectivo"], label: "−10 %", total: 785700 },
    ]);
  });

  it("descarta porcentajes inválidos", () => {
    expect(optionalDiscountLines(1000, [{ name: "X", percent: 0 }, { name: "Y", percent: 100 }])).toEqual([]);
  });
});
