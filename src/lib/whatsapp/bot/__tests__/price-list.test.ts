import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { buildPriceListBlock } from "@/lib/whatsapp/bot/price-list";
import { formatArs } from "@/lib/contract";

const one = (perDay: number) => [{ paymentMethods: "con cualquier medio de pago", total: perDay, pricePerDay: perDay, paymentDiscountPercent: null }];

describe("buildPriceListBlock", () => {
  it("sin autos con tarifa no agrega nada al prompt", () => {
    expect(buildPriceListBlock([])).toBeNull();
    expect(buildPriceListBlock([{ label: "X", gearbox: null, type: null, prices: null }])).toBeNull();
  });

  it("lista cada modelo con caja, tipo y precio por día", () => {
    const text = buildPriceListBlock([
      { label: "Fiat Cronos", gearbox: "Manual", type: null, prices: one(80_000) },
      { label: "Jeep Renegade", gearbox: "Automática", type: "SUV", prices: one(120_000) },
      { label: "Toyota Hilux", gearbox: null, type: "Camioneta", prices: null },
    ])!;
    expect(text).toContain(`- Fiat Cronos (caja manual): ${formatArs(80_000)} por día`);
    expect(text).toContain(`- Jeep Renegade (caja automática, SUV): ${formatArs(120_000)} por día`);
    expect(text).not.toContain("Toyota Hilux"); // sin tarifa: no se ofrece
    expect(text).toContain("check_availability");
  });

  it("con descuentos por medio de pago muestra un precio por cada opción", () => {
    const text = buildPriceListBlock([
      {
        label: "Fiat Cronos",
        gearbox: null,
        type: null,
        prices: [
          { paymentMethods: "con tarjeta", total: 80_000, pricePerDay: 80_000, paymentDiscountPercent: null },
          { paymentMethods: "con transferencia", total: 76_000, pricePerDay: 76_000, paymentDiscountPercent: 5 },
        ],
      },
    ])!;
    expect(text).toContain(`- Fiat Cronos: ${formatArs(80_000)} por día con tarjeta / ${formatArs(76_000)} por día con transferencia`);
  });
});
