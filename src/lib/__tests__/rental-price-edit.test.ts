import { describe, expect, it } from "vitest";
import { extrasForVehicle, resolveExtras, type WebExtra } from "@/lib/rental-price";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import {
  choiceLabels,
  extraChoicesFromStored,
  initialPriceEdit,
  parseSignedAmount,
  planContractPriceEdit,
  planTotalCorrection,
  pricingWithoutCorrections,
  priceEditSummary,
  sameChoices,
  storedRentalPrice,
  type PriceEditRental,
} from "@/lib/rental-price-edit";

const CATALOG: WebExtra[] = [
  { wpId: 1, name: "200km autos", cost: 20000, perDay: false, hasMany: true },
  { wpId: 2, name: "200km camionetas", cost: 35000, perDay: false, hasMany: true },
  { wpId: 3, name: "Mejora de Seguro", cost: 8000, perDay: true, hasMany: false },
  { wpId: 4, name: "Silla de bebé", cost: 5000, perDay: true, hasMany: true },
  { wpId: 5, name: "GPS", cost: 10000, perDay: false, hasMany: false },
];
const CAR_EXTRAS = extrasForVehicle(CATALOG, false);

const webRental = (over: Partial<PriceEditRental> = {}): PriceEditRental => ({
  pricing: null,
  bookingTotal: 500000,
  bookingPricePerDay: 80000,
  bookingDays: 5,
  bookingAccessories: "Silla de bebé ×2, GPS",
  bookingAccessoriesAmount: 60000,
  bookingInsuranceUpgrade: true,
  bookingKmPacks: 1,
  ...over,
});

describe("storedRentalPrice", () => {
  it("usa la reserva si el contrato no tiene total", () => {
    const s = storedRentalPrice(webRental({ pricing: { payments: [] } }));
    expect(s).toMatchObject({ source: "booking", total: 500000, rent: 400000, insuranceUpgrade: true, kmPacks: 1 });
  });

  it("usa el contrato si tiene total, con lo que le falte de la reserva", () => {
    const s = storedRentalPrice(webRental({ pricing: { total: 450000, dailyRate: 70000, accessoriesDesc: "" } }));
    expect(s).toMatchObject({ source: "contract", total: 450000, rent: 350000, accessoriesDesc: null, kmPacks: 1 });
  });
});

describe("extraChoicesFromStored", () => {
  it("reconoce accesorios con cantidad, la mejora de seguro y los packs del tipo del auto", () => {
    const choices = extraChoicesFromStored(storedRentalPrice(webRental({ bookingKmPacks: 3 })), CAR_EXTRAS);
    expect(choices).toEqual([
      { wpId: 1, qty: 3 },
      { wpId: 3, qty: 1 },
      { wpId: 4, qty: 2 },
      { wpId: 5, qty: 1 },
    ]);
  });

  it("ignora lo que no está en el catálogo", () => {
    const choices = extraChoicesFromStored(
      { accessoriesDesc: "Cadenas, gps", insuranceUpgrade: false, kmPacks: 0 },
      CAR_EXTRAS,
    );
    expect(choices).toEqual([{ wpId: 5, qty: 1 }]);
  });
});

describe("initialPriceEdit", () => {
  it("«Traslado y otros» completa el total guardado", () => {
    const init = initialPriceEdit(storedRentalPrice(webRental()), CAR_EXTRAS, 5);
    // Extras: pack 20.000 + seguro 8.000×5 + silla 5.000×5×2 + GPS 10.000 = 120.000
    expect(init).toMatchObject({ rent: 400000, other: -20000, total: 500000 });
  });

  it("sin precio guardado arranca en cero", () => {
    const init = initialPriceEdit(
      storedRentalPrice(webRental({ bookingTotal: null, bookingPricePerDay: null, bookingAccessories: null, bookingInsuranceUpgrade: false, bookingKmPacks: null })),
      CAR_EXTRAS,
      3,
    );
    expect(init).toEqual({ rent: 0, other: 0, choices: [], total: null, discount: null });
  });

  it("sin precio por día, el alquiler es el total menos los extras", () => {
    const init = initialPriceEdit(
      storedRentalPrice(webRental({ bookingPricePerDay: null, bookingAccessories: "GPS", bookingInsuranceUpgrade: false, bookingKmPacks: null })),
      CAR_EXTRAS,
      5,
    );
    expect(init).toMatchObject({ rent: 490000, other: 0 });
  });
});

describe("descuento acordado (v248)", () => {
  const discount = { amount: 50000, percent: 10, label: "Efectivo" };

  it("abre con el descuento y «Traslado y otros» sin absorberlo", () => {
    // Contrato: total 450.000 = 500.000 − 10 %.
    const init = initialPriceEdit(
      storedRentalPrice(webRental({ pricing: { total: 450000, discount } })),
      CAR_EXTRAS,
      5,
    );
    expect(init).toMatchObject({ rent: 400000, other: -20000, total: 450000, discount });
  });

  it("guarda el total con el descuento restado y lo saca si se borra", () => {
    const resolved = resolveExtras([], CAR_EXTRAS, 5);
    const base = {
      rent: 400000,
      other: 0,
      days: 5,
      extras: resolved,
      rentChanged: false,
      extrasChanged: false,
      deductibles: null,
      booking: { accessoriesAmount: null, kmPacks: null },
    };
    const withDiscount = planContractPriceEdit({ total: 400000, paid: 100000 }, { ...base, discount: { amount: 40000, percent: 10 } });
    expect(withDiscount).toMatchObject({ total: 360000, balance: 260000, discount: { amount: 40000, percent: 10 } });
    const without = planContractPriceEdit(withDiscount, { ...base, discount: null });
    expect(without.total).toBe(400000);
    expect(without.discount).toBeUndefined();
  });

  it("el historial dice el descuento de antes y el de ahora", () => {
    const summary = priceEditSummary({
      rentBefore: 100,
      rentAfter: 100,
      extrasBefore: [],
      extrasAfter: [],
      otherBefore: 0,
      otherAfter: 0,
      discountBefore: null,
      discountAfter: { amount: 5, percent: 5, label: "Transferencia" },
      format: (n) => `$${n}`,
    });
    expect(summary).toBe("sin descuento → Descuento (Transferencia, −5 %) $5");
  });
});

describe("planContractPriceEdit", () => {
  const deductibles = { deductible: 1000000, deductibleReduced: 500000 };

  it("sin cambios de detalle solo reescribe total y saldo", () => {
    const pricing = { total: 500000, paid: 100000, kmPackPrice: 18000, deductible: 1000000 };
    const next = planContractPriceEdit(pricing, {
      rent: 400000,
      other: 0,
      days: 5,
      extras: resolveExtras([], CAR_EXTRAS, 5),
      rentChanged: false,
      extrasChanged: false,
      deductibles,
      booking: { accessoriesAmount: null, kmPacks: null },
    });
    expect(next).toEqual({ ...pricing, total: 400000, balance: 300000 });
  });

  it("al sacar extras que la reserva traía los deja en cero (la entrega no los vuelve a precargar)", () => {
    const next = planContractPriceEdit(
      { payments: [] },
      {
        rent: 400000,
        other: 0,
        days: 5,
        extras: resolveExtras([], CAR_EXTRAS, 5),
        rentChanged: true,
        extrasChanged: true,
        deductibles,
        booking: { accessoriesAmount: 60000, kmPacks: 1 },
      },
    );
    expect(next).toMatchObject({
      total: 400000,
      dailyRate: 80000,
      days: 5,
      accessoriesDesc: "",
      accessoriesAmount: 0,
      kmPacks: 0,
      insuranceUpgrade: false,
    });
  });

  it("con la mejora de seguro baja la franquicia de Condiciones, no una escrita a mano", () => {
    const input = {
      rent: 400000,
      other: 0,
      days: 5,
      extras: resolveExtras([{ wpId: 3, qty: 1 }], CAR_EXTRAS, 5),
      rentChanged: false,
      extrasChanged: true,
      deductibles,
      booking: { accessoriesAmount: null, kmPacks: null },
    };
    expect(planContractPriceEdit({ total: 1, deductible: 1000000 }, input).deductible).toBe(500000);
    expect(planContractPriceEdit({ total: 1, deductible: 750000 }, input).deductible).toBe(750000);
    expect(planContractPriceEdit({ total: 1, deductible: 1000000 }, input).total).toBe(440000);
  });

  it("los packs de km pasan con su precio", () => {
    const next = planContractPriceEdit(
      { total: 1 },
      {
        rent: 100000,
        other: 25000,
        days: 2,
        extras: resolveExtras([{ wpId: 1, qty: 2 }], CAR_EXTRAS, 2),
        rentChanged: false,
        extrasChanged: true,
        deductibles: null,
        booking: { accessoriesAmount: null, kmPacks: null },
      },
    );
    expect(next).toMatchObject({ total: 165000, kmPacks: 2, kmPackPrice: 20000 });
    expect(next).not.toHaveProperty("accessoriesAmount");
  });
});

describe("helpers", () => {
  it("sameChoices no depende del orden ni de las cantidades en cero", () => {
    expect(sameChoices([{ wpId: 1, qty: 2 }, { wpId: 3, qty: 1 }], [{ wpId: 3, qty: 1 }, { wpId: 1, qty: 2 }, { wpId: 4, qty: 0 }])).toBe(true);
    expect(sameChoices([{ wpId: 1, qty: 2 }], [{ wpId: 1, qty: 3 }])).toBe(false);
  });

  it("parseSignedAmount acepta negativos", () => {
    expect(parseSignedAmount("-5.000", parseAmount)).toBe(-5000);
    expect(parseSignedAmount("27.500", parseAmount)).toBe(27500);
    expect(parseSignedAmount("", parseAmount)).toBe(0);
    expect(parseSignedAmount("abc", parseAmount)).toBeNull();
  });

  it("resumen y nombres", () => {
    expect(choiceLabels([{ wpId: 4, qty: 2 }, { wpId: 5, qty: 1 }], CAR_EXTRAS)).toEqual(["Silla de bebé ×2", "GPS"]);
    expect(
      priceEditSummary({
        rentBefore: 100,
        rentAfter: 120,
        extrasBefore: [],
        extrasAfter: ["GPS"],
        otherBefore: 0,
        otherAfter: 0,
        format: (n) => `$${n}`,
      }),
    ).toBe("Alquiler $100 → $120 · Extras: ninguno → GPS");
  });
});

describe("corrección del total de una reserva finalizada (v295)", () => {
  const pricing = {
    total: 850000,
    paid: 500000,
    sena: 100000,
    balance: 250000,
    days: 5,
    dailyRate: 120000,
    discount: { amount: 20000 },
    payments: [{ methodName: "Efectivo", amount: 500000, adjustedAmount: 500000 }],
  };

  it("cambia total y saldo, saca el descuento y no toca el resto", () => {
    const expected: Partial<typeof pricing> = { ...pricing, total: 600000, balance: 0 };
    delete expected.discount;
    expect(planTotalCorrection(pricing, 600000)).toEqual(expected);
  });

  it("un total menor a lo pagado deja saldo a favor", () => {
    expect(planTotalCorrection(pricing, 550000).balance).toBe(-50000);
  });

  it("el acta vuelve al total firmado, también con varias correcciones", () => {
    const corrected = planTotalCorrection(planTotalCorrection(pricing, 700000), 600000);
    expect(
      pricingWithoutCorrections(corrected, [
        { previousTotal: 850000, newTotal: 700000 },
        { previousTotal: 700000, newTotal: 600000 },
      ]),
    ).toMatchObject({ total: 850000, balance: 250000 });
  });

  it("sin correcciones, el contrato queda igual", () => {
    expect(pricingWithoutCorrections(pricing, [])).toBe(pricing);
  });
});
