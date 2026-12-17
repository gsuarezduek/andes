import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import { Prisma } from "@prisma/client";
import { buildConfirmationData, confirmationFileName, type ConfirmationRentalInput } from "@/lib/booking-confirmation/data";
import { BookingConfirmationDocument } from "@/lib/booking-confirmation/pdf";
import { CONFIRMATION_LOCALES, type ConfirmationLocale } from "@/lib/booking-confirmation/dictionary";
import type { ContractPricing } from "@/lib/contract";

const AIRPORT = "Aeropuerto Internacional de Mendoza";
const dec = (n: number) => new Prisma.Decimal(n);
// "$ 1.000" de Intl es-AR lleva espacio duro; el texto extraído del PDF también.
const norm = (s: string) => s.replace(/ /g, " ");

/** Reserva #3427 como la tiene Andes antes de la entrega (ejemplo confirmacion-3427.pdf). */
function rental3427(overrides: Partial<ConfirmationRentalInput> = {}): ConfirmationRentalInput {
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
    // Total de VikRentCar: alquiler + traslado − 10 % por días (Andes no guarda esas dos líneas).
    bookingTotal: dec(949500),
    bookingPaid: null,
    // Seña cargada con "Agregar pago" (PIX).
    pricing: {
      paid: 100000,
      payments: [{ methodName: "PIX", amount: 100000, adjustedAmount: 100000, cashMovementId: "cm1" }],
    } satisfies ContractPricing,
    vehicle: { brand: "Renault", model: "Kwid Iconic 1.0" },
    extensions: [],
    ...overrides,
  };
}

async function pdfText(input: ConfirmationRentalInput, locale: ConfirmationLocale): Promise<string> {
  const logo = readFileSync(path.join(process.cwd(), "public", "brand", "mdz-logo-bw.png"));
  const element = createElement(BookingConfirmationDocument, {
    data: buildConfirmationData(input, locale),
    logoDataUri: `data:image/png;base64,${logo.toString("base64")}`,
  }) as unknown as ReactElement<DocumentProps>;
  const pdf = await renderToBuffer(element);
  expect(pdf.subarray(0, 4).toString("latin1")).toBe("%PDF");
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: pdf });
  try {
    const result = await parser.getText();
    expect(result.pages).toHaveLength(1); // una sola página
    return norm(result.pages.map((p) => p.text).join("\n"));
  } finally {
    await parser.destroy();
  }
}

describe("buildConfirmationData", () => {
  it("#3427: datos del ejemplo; total/pagado/saldo de Andes; sin desglose porque no cierra", () => {
    const d = buildConfirmationData(rental3427(), "es");
    expect(d.number).toBe("3427");
    expect(d.statusLabel).toBe("CONFIRMADA");
    expect(d.createdDate).toBe("04/12/2026");
    expect(d.vehicle).toBe("Renault Kwid Iconic 1.0");
    expect(d.pickup).toEqual({ when: "Domingo 27/12/2026 · 16:00 hs", place: AIRPORT });
    expect(d.dropoff).toEqual({ when: "Miércoles 06/01/2027 · 13:00 hs", place: AIRPORT });
    expect(d.days).toBe("10 días");
    // 10 × 100.000 ≠ 949.500 (traslado y descuento no están en Andes) → no se inventan líneas.
    expect(d.priceLines).toEqual([]);
    expect(norm(d.total!)).toBe("$ 949.500");
    expect(norm(d.paid!)).toBe("$ 100.000");
    expect(norm(d.balance!)).toBe("$ 849.500");
  });

  it("textos fijos traducidos; datos iguales en los tres idiomas", () => {
    const [es, pt, en] = CONFIRMATION_LOCALES.map((l) => buildConfirmationData(rental3427(), l));
    expect(pt.pickup.when).toBe("Domingo 27/12/2026 · 16:00 h");
    expect(en.pickup.when).toBe("Sunday 27/12/2026 · 16:00");
    expect(pt.dropoff.when.startsWith("Quarta-feira 06/01/2027")).toBe(true);
    expect([pt.statusLabel, en.statusLabel]).toEqual(["CONFIRMADA", "CONFIRMED"]);
    for (const d of [pt, en]) {
      expect(d.total).toBe(es.total);
      expect(d.paid).toBe(es.paid);
      expect(d.balance).toBe(es.balance);
      expect(d.clientName).toBe(es.clientName);
      expect(d.pickup.place).toBe(es.pickup.place);
    }
  });

  it("con contrato, extras y extensión que cierran contra el total: detalla y saldo cero", () => {
    const d = buildConfirmationData(
      rental3427({
        status: "active",
        pricing: {
          days: 5,
          dailyRate: 80000,
          kmPacks: 2,
          kmPackPrice: 20000,
          accessoriesDesc: "Silla de bebé",
          accessoriesAmount: 15000,
          total: 535000, // 400.000 + 40.000 + 15.000 + extensión 80.000
          sena: 100000,
          paid: 435000,
          balance: 0,
        } satisfies ContractPricing,
        extensions: [
          { extraDays: 1, amount: dec(80000) },
          { extraDays: 2, amount: null }, // detectada por el sync, sin cobrar: no suma
        ],
      }),
      "es",
    );
    expect(d.statusLabel).toBe("EN CURSO");
    expect(d.days).toBe("6 días");
    expect(d.priceLines.map((l) => [norm(l.label), norm(l.amount)])).toEqual([
      ["Alquiler: 5 días × $ 80.000", "$ 400.000"],
      ["Km adicionales: 2 × 200 km", "$ 40.000"],
      ["Silla de bebé", "$ 15.000"],
      ["Extensión (+1 día)", "$ 80.000"],
    ]);
    expect(norm(d.total!)).toBe("$ 535.000");
    expect(norm(d.paid!)).toBe("$ 535.000");
    expect(norm(d.balance!)).toBe("$ 0");
  });

  it("con extras y un descuento en el total: no detalla (no inventa la línea de descuento)", () => {
    const d = buildConfirmationData(
      rental3427({
        pricing: null,
        bookingDays: 8,
        bookingPricePerDay: dec(70000),
        bookingAccessories: "200km autos ×2",
        bookingAccessoriesAmount: dec(40000),
        bookingTotal: dec(544000), // (560.000 + 40.000) − descuento
        bookingPaid: dec(544000),
      }),
      "es",
    );
    expect(d.priceLines).toEqual([]);
    expect(d.days).toBe("8 días");
    expect(norm(d.total!)).toBe("$ 544.000");
    expect(norm(d.balance!)).toBe("$ 0");
  });

  it("descuento acordado (v248): línea propia, desglose que cierra y saldo con el descuento", () => {
    // Alta manual: 3 días × 100.000 + traslado 27.500, −5 % por transferencia.
    const d = buildConfirmationData(
      rental3427({
        wpBookingId: null,
        bookingDays: 3,
        bookingPricePerDay: dec(100000),
        bookingTotal: dec(311125),
        pricing: { total: 311125, discount: { amount: 16375, percent: 5, label: "Transferencia o Cripto" } },
      }),
      "es",
    );
    // El traslado no se guarda aparte: el desglose no cierra y no se muestra.
    expect(d.priceLines).toEqual([]);
    expect(d.discount).toEqual({ label: "Descuento (Transferencia o Cripto, 5 %)", amount: expect.stringContaining("16.375") });
    expect(norm(d.total!)).toBe("$ 311.125");
    expect(norm(d.balance!)).toBe("$ 311.125");

    // Sin traslado: alquiler − descuento = total, así que detalla.
    const closes = buildConfirmationData(
      rental3427({
        bookingDays: 3,
        bookingPricePerDay: dec(100000),
        bookingTotal: dec(280000),
        pricing: { total: 280000, discount: { amount: 20000 } },
      }),
      "en",
    );
    expect(closes.priceLines).toHaveLength(1);
    expect(closes.priceLines[0]!.label).toContain("Rental: 3 days");
    expect(closes.discount?.label).toBe("Discount");
    expect(norm(closes.total!)).toBe("$ 280.000");
  });

  it("antes de la entrega con extras que cierran: detalla con los datos de VikRentCar", () => {
    const d = buildConfirmationData(
      rental3427({
        pricing: null,
        bookingDays: 3,
        bookingPricePerDay: dec(70000),
        bookingAccessories: "200km autos",
        bookingAccessoriesAmount: dec(20000),
        bookingTotal: dec(230000),
        bookingPaid: null,
      }),
      "pt",
    );
    expect(d.priceLines.map((l) => norm(l.label))).toEqual(["Aluguel: 3 dias × $ 70.000", "200km autos"]);
    // Sin pagos, Andes muestra el saldo como "—": la confirmación tampoco lo inventa.
    expect(d.paid).toBeNull();
    expect(d.balance).toBeNull();
  });

  it("antes de la entrega con packs de km aparte (v209): una línea de packs y otra de accesorios", () => {
    const d = buildConfirmationData(
      rental3427({
        pricing: null,
        bookingDays: 3,
        bookingPricePerDay: dec(70000),
        bookingKmPacks: 2,
        bookingKmPackPrice: dec(20000),
        bookingAccessories: "Silla de bebé",
        bookingAccessoriesAmount: dec(15000),
        bookingTotal: dec(265000),
        bookingPaid: null,
      }),
      "es",
    );
    expect(d.priceLines.map((l) => [norm(l.label), norm(String(l.amount))])).toEqual([
      ["Alquiler: 3 días × $ 70.000", "$ 210.000"],
      ["Km adicionales: 2 × 200 km", "$ 40.000"],
      ["Silla de bebé", "$ 15.000"],
    ]);
  });

  it("reserva manual: código corto interno, pendiente y sin unidad", () => {
    const d = buildConfirmationData(
      rental3427({ wpBookingId: null, bookingConfirmed: false, vehicle: null, bookingModel: null }),
      "en",
    );
    expect(d.number).toBe("YZ3427");
    expect(d.statusLabel).toBe("PENDING CONFIRMATION");
    expect(d.vehicle).toBeNull();
    expect(confirmationFileName(d.number, "en")).toBe("confirmacion-YZ3427-en.pdf");
  });

  it("saldo a favor del cliente no se imprime negativo", () => {
    const d = buildConfirmationData(
      rental3427({ pricing: { total: 100000, paid: 120000, balance: -20000 } satisfies ContractPricing }),
      "es",
    );
    expect(norm(d.balance!)).toBe("$ 0");
  });

  it("nombre del archivo", () => {
    expect(confirmationFileName("3427", "es")).toBe("confirmacion-3427-es.pdf");
    expect(confirmationFileName("3427", "pt")).toBe("confirmacion-3427-pt.pdf");
  });
});

describe("BookingConfirmationDocument", () => {
  // Una reserva con todo lo interno cargado: nada de eso puede llegar al PDF.
  const withInternalData = {
    ...rental3427(),
    bookingNote: "NOTA-INTERNA cliente conflictivo, CBU 0000003100012345678901 alias mdz.rent",
    teamNotes: [{ body: "COMENTARIO-EQUIPO cobrar fuera de horario" }],
    bookingPaymentMethod: "Transferencia Galicia",
  } as ConfirmationRentalInput;

  it.each(CONFIRMATION_LOCALES)("#3427 en %s: una página, datos y textos fijos, sin nada interno", async (locale) => {
    const text = await pdfText(withInternalData, locale);
    for (const expected of [
      "3427",
      "Karla de Oliveira",
      "Renault Kwid Iconic 1.0",
      "27/12/2026 · 16:00",
      "06/01/2027 · 13:00",
      AIRPORT,
      "$ 949.500",
      "$ 100.000",
      "$ 849.500",
      "+54 9 261 230-6787",
      "mdzrentacar.com",
    ]) {
      expect(text).toContain(expected);
    }
    const fixed = {
      es: ["Confirmación de reserva", "CONFIRMADA", "Saldo pendiente", "Licencia de conducir vigente (aceptamos licencias extranjeras).", "DNI o pasaporte.", "Tarjeta de crédito a nombre del titular para la garantía.", "Atención de 9 a 20 hs"],
      pt: ["Confirmação de reserva", "CONFIRMADA", "Saldo pendente", "Carteira de motorista válida (aceitamos carteiras estrangeiras).", "Documento de identidade (RG) ou passaporte.", "Cartão de crédito em nome do titular para a garantia.", "Atendimento das 9h às 20h"],
      en: ["Booking confirmation", "CONFIRMED", "Balance due", "Valid driver's license (foreign licenses accepted).", "ID card or passport.", "Credit card in the main driver's name for the security deposit.", "Open from 9:00 to 20:00"],
    }[locale];
    for (const expected of fixed) expect(text).toContain(expected);
    for (const forbidden of ["NOTA-INTERNA", "COMENTARIO-EQUIPO", "CBU", "alias", "Galicia", "PIX", "fuera de horario", "Económico"]) {
      expect(text).not.toContain(forbidden);
    }
  }, 30000);
});
