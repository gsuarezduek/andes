import { describe, expect, it } from "vitest";
import { parseJsonWithDates } from "@/lib/client/json-dates";

describe("parseJsonWithDates", () => {
  it("devuelve las filas iguales a como salieron, con sus fechas (también las anidadas)", () => {
    const rows = [
      {
        id: "m1",
        description: "Seña",
        amount: 1500.5,
        createdAt: new Date("2026-12-28T22:04:26.545Z"),
        debitDate: new Date("2027-01-10T03:00:00.000Z"),
        recordedAt: null,
        changeRequest: { createdAt: new Date("2026-12-27T12:00:00.000Z"), resolvedAt: null, note: null },
      },
    ];
    expect(parseJsonWithDates(JSON.stringify({ rows }))).toEqual({ rows });
  });

  it("no convierte textos: ni una fecha escrita en el detalle ni un campo de fecha con otra cosa", () => {
    const data = { description: "2026-12-28T22:04:26.545Z", createdAt: "ayer", updatedAt: "2026-12-28" };
    expect(parseJsonWithDates(JSON.stringify(data))).toEqual(data);
  });
});
