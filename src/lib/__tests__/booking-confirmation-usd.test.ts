import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import type { ConfirmationRentalInput } from "@/lib/booking-confirmation/data";
import { buildUsdRentalMessage } from "@/lib/booking-confirmation/usd-message";
import type { ContractPricing } from "@/lib/contract";

const dec = (n: number) => new Prisma.Decimal(n);
const AIRPORT = "Aeropuerto Internacional de Mendoza";
// Intl es-AR separa la moneda con espacio duro.
const norm = (s: string) => s.replace(/\u00a0/g, " ");

function rental(overrides: Partial<ConfirmationRentalInput> = {}): ConfirmationRentalInput {
  return {
    id: "cmabcdef0000xyz3427",
    wpBookingId: 3427,
    status: "reserved",
    bookingConfirmed: true,
    bookingCreatedAt: new Date("2026-12-04T15:00:00Z"),
    createdAt: new Date("2026-12-04T15:10:00Z"),
    clientName: "Karla de Oliveira",
    startAt: new Date("2026-12-27T19:00:00Z"), // 16:00 Mendoza
    endAt: new Date("2027-01-06T16:00:00Z"), // 13:00 Mendoza
    bookingPickupPlace: AIRPORT,
    bookingReturnPlace: AIRPORT,
    bookingDays: 10,
    bookingPricePerDay: dec(100000),
    bookingAccessories: null,
    bookingAccessoriesAmount: null,
    bookingKmPacks: null,
    bookingKmPackPrice: null,
    bookingModel: "Renault Kwid Iconic 1.0",
    bookingTotal: dec(949500),
    bookingPaid: null,
    pricing: {
      paid: 100000,
      payments: [{ methodName: "PIX", amount: 100000, adjustedAmount: 100000, cashMovementId: "cm1" }],
    } satisfies ContractPricing,
    vehicle: { brand: "Renault", model: "Kwid Iconic 1.0" },
    extensions: [],
    ...overrides,
  };
}

function textOf(res: ReturnType<typeof buildUsdRentalMessage>): string {
  if ("error" in res) throw new Error(res.error);
  return norm(res.text);
}

describe("buildUsdRentalMessage (v276)", () => {
  it("pasa total, pagado y saldo a dólares con el dólar de precios, y cierra la cuenta", () => {
    // $ 949.500 / 1.705 = 556,9 → US$ 557; $ 100.000 → US$ 59; saldo 557 − 59.
    const text = textOf(buildUsdRentalMessage(rental(), "es", 1705));
    expect(text.split("\n")).toEqual([
      "¡Hola Karla! Te paso los datos de tu reserva N.º 3427 en dólares:",
      "",
      "🚗 Renault Kwid Iconic 1.0",
      `📍 Retiro: Domingo 27/12/2026 · 16:00 hs · ${AIRPORT}`,
      `📍 Devolución: Miércoles 06/01/2027 · 13:00 hs · ${AIRPORT}`,
      "📅 10 días",
      "💵 Total: US$ 557",
      "✅ Pagado: US$ 59",
      "💳 Saldo pendiente: US$ 498",
      "",
      "💱 Los valores en dólares son con la cotización de hoy ($ 1.705 por dólar). Si pagás en pesos, se toma la cotización del día en que pagues.",
    ]);
  });

  it("en inglés y portugués", () => {
    const en = textOf(buildUsdRentalMessage(rental(), "en", 1705));
    expect(en).toContain("Hi Karla! Here are the details of your booking No. 3427 in US dollars:");
    expect(en).toContain("💳 Balance due: US$ 498");
    expect(en).toContain("today's exchange rate (ARS 1,705 per dollar). If you pay in Argentine pesos");
    const pt = textOf(buildUsdRentalMessage(rental(), "pt", 1705));
    expect(pt).toContain("Olá, Karla! Seguem os dados da sua reserva N.º 3427 em dólares:");
  });

  it("sin pagos no muestra «Pagado»; todo pago lo dice", () => {
    const unpaid = textOf(buildUsdRentalMessage(rental({ pricing: null }), "es", 1705));
    expect(unpaid).not.toContain("Pagado");
    expect(unpaid).toContain("💳 Saldo pendiente: US$ 557");
    const full = textOf(
      buildUsdRentalMessage(rental({ pricing: { total: 949500, paid: 949500 } satisfies ContractPricing }), "es", 1705),
    );
    expect(full).toContain("✅ Ya está todo pago. ¡Gracias!");
    expect(full).not.toContain("Saldo pendiente");
  });

  it("errores: sin dólar o sin precio", () => {
    expect(buildUsdRentalMessage(rental(), "es", null)).toEqual({
      error: "No hay dólar de precios (Vehículos → Tarifas → Precios en USD).",
    });
    expect(buildUsdRentalMessage(rental({ bookingTotal: null, pricing: null }), "es", 1705)).toEqual({
      error: "La reserva no tiene precio cargado.",
    });
  });
});
