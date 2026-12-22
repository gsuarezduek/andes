import { describe, expect, it } from "vitest";
import { formatArs, formatMoney } from "@/lib/contract";
import {
  formatDeliveryLines,
  formatPriceOptionsBlock,
  formatPriceOptionsInline,
  joinMethods,
  priceOptionLabel,
  quotePriceOptions,
} from "../quote-price-options";

const transfer = { name: "Transferencia Argentina", value: -5, unit: "percent" as const };
const crypto = { name: "Cripto", value: -5, unit: "percent" as const };

describe("quotePriceOptions", () => {
  it("sin ajustes, solo el precio de lista", () => {
    expect(quotePriceOptions(213_000, 3, [])).toMatchObject([
      { kind: "list", methods: [], adjustmentLabel: null, total: 213_000, perDay: 71_000 },
    ]);
  });

  it("agrupa los medios con el mismo descuento y deja el de lista para el resto", () => {
    const options = quotePriceOptions(213_000, 3, [transfer, crypto]);
    expect(options).toMatchObject([
      {
        kind: "discount",
        methods: ["Transferencia Argentina", "Cripto"],
        adjustmentLabel: "−5 %",
        total: 202_350,
        perDay: 67_450,
      },
      { kind: "list", methods: [], adjustmentLabel: null, total: 213_000, perDay: 71_000 },
    ]);
  });

  it("ordena descuentos, lista y recargos; soporta montos fijos", () => {
    const options = quotePriceOptions(100_000, 1, [
      { name: "Stripe", value: 3, unit: "percent" },
      { name: "Efectivo", value: -2_000, unit: "fixed" },
      transfer,
    ]);
    expect(options.map((o) => [o.kind, o.total, o.adjustmentLabel])).toEqual([
      ["discount", 95_000, "−5 %"],
      ["discount", 98_000, `−${formatArs(2_000)}`],
      ["list", 100_000, null],
      ["charge", 103_000, "+3 %"],
    ]);
  });

  it("ignora ajustes en cero y no deja un total negativo", () => {
    expect(quotePriceOptions(1_000, 1, [{ name: "X", value: 0, unit: "percent" }])).toHaveLength(1);
    expect(quotePriceOptions(1_000, 1, [{ name: "X", value: -5_000, unit: "fixed" }])[0]!.total).toBe(0);
  });
});

describe("textos", () => {
  it("une los medios con coma y 'o'", () => {
    expect(joinMethods(["A"])).toBe("A");
    expect(joinMethods(["A", "B", "C"])).toBe("A, B o C");
  });

  it("arma la línea y el bloque del mensaje de WhatsApp", () => {
    const options = quotePriceOptions(213_000, 3, [transfer, crypto]);
    expect(priceOptionLabel(options[0]!)).toBe("con Transferencia Argentina o Cripto (−5 %)");
    expect(formatPriceOptionsInline(options, "total")).toBe(
      `${formatArs(202_350)} con Transferencia Argentina o Cripto (−5 %) · ${formatArs(213_000)} con otros medios de pago`,
    );
    expect(formatPriceOptionsBlock(options)).toBe(
      [
        `💰 Con Transferencia Argentina o Cripto (−5 %): ${formatArs(67_450)} por día · Total ${formatArs(202_350)}`,
        `💳 Con otros medios de pago: ${formatArs(71_000)} por día · Total ${formatArs(213_000)}`,
      ].join("\n"),
    );
  });

  it("sin descuentos, el mensaje queda como siempre", () => {
    const options = quotePriceOptions(213_000, 3, []);
    expect(formatPriceOptionsInline(options, "perDay")).toBe(formatArs(71_000));
    expect(formatPriceOptionsBlock(options)).toBe(`💰 Precio por día: ${formatArs(71_000)}\n💵 Total: ${formatArs(213_000)}`);
  });
});

describe("quotePriceOptions con traslado", () => {
  it("el descuento alcanza al traslado; el precio por día es solo el del auto", () => {
    expect(quotePriceOptions(210_000, 3, [transfer], 25_000)).toMatchObject([
      {
        kind: "discount",
        methods: ["Transferencia Argentina"],
        adjustmentLabel: "−5 %",
        total: 223_250,
        perDay: 66_500,
      },
      { kind: "list", methods: [], adjustmentLabel: null, total: 235_000, perDay: 70_000 },
    ]);
  });

  it("un ajuste fijo se aplica una sola vez sobre el total con traslado", () => {
    const [cash] = quotePriceOptions(100_000, 2, [{ name: "Efectivo", value: -2_000, unit: "fixed" }], 25_000);
    expect(cash!.total).toBe(123_000);
  });
});

describe("formatDeliveryLines", () => {
  it("mismo lugar en una línea, distintos separados, traslado aparte", () => {
    expect(formatDeliveryLines("Aeropuerto Mendoza Auto", "Aeropuerto Mendoza Auto", 25_000)).toEqual([
      "📍 Retiro y devolución: Aeropuerto Mendoza Auto",
      `🚗 Traslado: ${formatArs(25_000)} (incluido en el total)`,
    ]);
    expect(formatDeliveryLines("Oficina Mendoza Ciudad", "Aeropuerto Mendoza Auto", 0)).toEqual([
      "📍 Retiro: Oficina Mendoza Ciudad · Devolución: Aeropuerto Mendoza Auto",
    ]);
    expect(formatDeliveryLines(null, null, 0)).toEqual([]);
    expect(formatDeliveryLines("Otro (cotizar por WhatsApp o mail)", "Oficina Mendoza Ciudad", 0)).toEqual([
      "📍 Retiro: Otro (cotizar por WhatsApp o mail) · Devolución: Oficina Mendoza Ciudad",
      "🚗 Traslado: a cotizar (no incluido en el total)",
    ]);
  });
});

describe("quotePriceOptions con alquiler largo (v156)", () => {
  const tiers = [
    { fromDays: 8, percent: 10 },
    { fromDays: 16, percent: 15 },
  ];
  const transferPct = { name: "Transferencia Argentina", value: -5, unit: "percent" as const };

  it("no aplica con 7 días o menos", () => {
    const [list] = quotePriceOptions(700_000, 7, [], 0, tiers);
    expect(list).toMatchObject({ total: 700_000, perDay: 100_000, longRental: null });
  });

  it("aplica el tramo más alto y el % del medio de pago sobre el precio ya rebajado, como la web (v222)", () => {
    const options = quotePriceOptions(800_000, 8, [transferPct], 0, tiers);
    // 800.000 − 10 % = 720.000, y − 5 % = 684.000 (14,5 %); el resto de los medios, solo el 10 %.
    expect(options).toMatchObject([
      { kind: "discount", total: 684_000, perDay: 85_500, paymentDiscountPercent: 5, longRental: { fromDays: 8, percent: 10 } },
      { kind: "list", total: 720_000, perDay: 90_000, paymentDiscountPercent: null },
    ]);
    expect(quotePriceOptions(1_600_000, 16, [], 0, tiers)[0]).toMatchObject({ total: 1_360_000, longRental: { percent: 15 } });
  });

  it("no descuenta el alquiler largo del traslado (el del medio de pago sí)", () => {
    const options = quotePriceOptions(800_000, 8, [transferPct], 20_000, tiers);
    expect(options[0].total).toBe(684_000 + 19_000);
    expect(options[1].total).toBe(720_000 + 20_000);
  });

  it("el bloque del mensaje avisa el descuento ya aplicado", () => {
    const block = formatPriceOptionsBlock(quotePriceOptions(800_000, 8, [], 0, tiers));
    expect(block.split("\n")[0]).toBe("🏷️ Descuento por alquiler largo (desde 8 días): −10 % (ya aplicado)");
    expect(block).toContain(`💵 Total: ${formatArs(720_000)}`);
  });
});

describe("quotePriceOptions con descuento acordado (v249)", () => {
  it("un % va sobre alquiler + traslado, antes del descuento del medio de pago", () => {
    const options = quotePriceOptions(210_000, 3, [transfer], 25_000, [], { mode: "percent", value: 10 });
    // 235.000 − 10 % = 211.500; con −5 %: 200.925. Precio por día: 189.000 / 3.
    expect(options).toMatchObject([
      { kind: "discount", total: 200_925, perDay: 59_850, manualDiscount: 23_500 },
      { kind: "list", total: 211_500, perDay: 63_000, manualDiscount: 23_500 },
    ]);
  });

  it("un monto fijo se resta una vez, repartido entre alquiler y traslado", () => {
    const [list] = quotePriceOptions(200_000, 2, [], 50_000, [], { mode: "amount", value: 25_000 });
    expect(list).toMatchObject({ total: 225_000, perDay: 90_000, manualDiscount: 25_000 });
  });

  it("nunca deja el total negativo", () => {
    const [list] = quotePriceOptions(10_000, 1, [], 0, [], { mode: "amount", value: 50_000 });
    expect(list).toMatchObject({ total: 0, manualDiscount: 10_000 });
  });

  it("el mensaje lo aclara arriba de los precios", () => {
    const discount = { mode: "percent" as const, value: 10 };
    const block = formatPriceOptionsBlock(quotePriceOptions(100_000, 2, [], 0, [], discount), discount);
    expect(block.split("\n")[0]).toBe("🏷️ Descuento −10 % (ya aplicado)");
    const fixed = { mode: "amount" as const, value: 20_000 };
    expect(formatPriceOptionsBlock(quotePriceOptions(100_000, 2, [], 0, [], fixed), fixed)).toContain(
      `🏷️ Descuento de ${formatArs(20_000)} (ya aplicado)`,
    );
  });
});

describe("presupuesto en dólares (v275)", () => {
  const usd = (n: number) => formatMoney(n, "usd");

  it("los montos del mensaje van en dólares", () => {
    const options = quotePriceOptions(240, 4, [transfer], 16, [], null, "usd");
    expect(options).toMatchObject([
      { kind: "discount", total: 243 }, // (240 + 16) − 5 % = 243,2
      { kind: "list", total: 256, perDay: 60 },
    ]);
    const block = formatPriceOptionsBlock(options, null, "usd");
    expect(block).toContain(`${usd(60)} por día · Total ${usd(256)}`);
    expect(block).not.toContain("$ 256");
    expect(formatPriceOptionsInline(options, "total", "usd")).toContain(usd(243));
    expect(formatDeliveryLines("Aeropuerto", "Aeropuerto", 16, "usd")).toContain(
      `🚗 Traslado: ${usd(16)} (incluido en el total)`,
    );
  });

  it("un descuento en monto y un ajuste fijo, en dólares", () => {
    const fixed = { mode: "amount" as const, value: 20 };
    const options = quotePriceOptions(200, 2, [{ name: "Efectivo", value: -2, unit: "fixed" }], 0, [], fixed, "usd");
    expect(options[0]).toMatchObject({ adjustmentLabel: `−${usd(2)}`, total: 178 });
    expect(formatPriceOptionsBlock(options, fixed, "usd")).toContain(`🏷️ Descuento de ${usd(20)} (ya aplicado)`);
  });
});
