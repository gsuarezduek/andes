import { describe, expect, it } from "vitest";
import { extendedContract, extensionExtraDays, suggestedExtensionAmount } from "@/lib/rental-extension";

describe("extensionExtraDays", () => {
  it("cuenta días completos redondeando hacia arriba", () => {
    const prev = new Date("2026-09-20T12:00:00Z");
    expect(extensionExtraDays(prev, new Date("2026-09-22T12:00:00Z"))).toBe(2);
    expect(extensionExtraDays(prev, new Date("2026-09-21T13:00:00Z"))).toBe(2); // día empezado cuenta entero
    expect(extensionExtraDays(prev, new Date("2026-09-21T12:00:00Z"))).toBe(1);
  });

  it("devuelve 0 si la nueva fecha no es posterior", () => {
    const prev = new Date("2026-09-20T12:00:00Z");
    expect(extensionExtraDays(prev, prev)).toBe(0);
    expect(extensionExtraDays(prev, new Date("2026-09-19T12:00:00Z"))).toBe(0);
  });
});

describe("suggestedExtensionAmount", () => {
  it("multiplica la tarifa diaria por los días extra", () => {
    expect(suggestedExtensionAmount(15000, 2)).toBe(30000);
  });

  it("devuelve null sin tarifa o sin días extra", () => {
    expect(suggestedExtensionAmount(null, 2)).toBeNull();
    expect(suggestedExtensionAmount(15000, 0)).toBeNull();
  });
});

describe("extendedContract", () => {
  const noBooking = { total: null, pricePerDay: null, days: null };

  it("suma el cargo al total del contrato, sin tocar los días", () => {
    const next = extendedContract({ total: 300_000, days: 3, dailyRate: 100_000, paid: 300_000 }, noBooking, 100_000);
    expect(next).toMatchObject({ total: 400_000, days: 3, dailyRate: 100_000, balance: 100_000 });
  });

  it("antes de la entrega, sin contrato, parte del total de la orden de la web y guarda su tarifa y días", () => {
    const next = extendedContract({}, { total: 330_000, pricePerDay: 100_000, days: 3 }, 100_000);
    expect(next).toMatchObject({ total: 430_000, days: 3, dailyRate: 100_000 });
  });

  it("conserva los pagos ya cargados y no pisa tarifa ni días del contrato", () => {
    const pricing = { dailyRate: 90_000, days: 2, payments: [], paid: 50_000 };
    const next = extendedContract(pricing, { total: 200_000, pricePerDay: 100_000, days: 2 }, 90_000);
    expect(next).toMatchObject({ total: 290_000, dailyRate: 90_000, days: 2, paid: 50_000, payments: [] });
  });

  it("sin ningún total devuelve null", () => {
    expect(extendedContract({ dailyRate: 100_000 }, noBooking, 100_000)).toBeNull();
  });
});
