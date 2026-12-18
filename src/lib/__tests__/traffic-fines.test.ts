import { describe, expect, it } from "vitest";
import { normalizePlate, splitPlate } from "@/lib/traffic-fines/plate";
import { fineWindow, matchFine, middayOf, rentalPeriod, type FineRentalCandidate } from "@/lib/traffic-fines/match";
import { CiudadFormatError, parseArsAmount, parseCiudadResults, parseFineDate } from "@/lib/traffic-fines/ciudad-parse";
import { AUTO_JURISDICTION_KEYS, MONTHLY_JURISDICTIONS, isAutoJurisdiction, isFineJurisdiction, jurisdictionLabel } from "@/lib/traffic-fines/jurisdictions";
import { GuaymallenFormatError, parseGuaymallenDate, parseGuaymallenResults } from "@/lib/traffic-fines/guaymallen";
import { monthKeyOf, monthLabel } from "@/lib/traffic-fines/status";
import { mendozaWallTimeToUtc } from "@/lib/datetime";

const at = (wall: string) => mendozaWallTimeToUtc(wall);

describe("splitPlate", () => {
  it("reads old and Mercosur plates, ignoring spaces and dashes", () => {
    expect(splitPlate("abc 123")).toEqual({ format: "old", letters: "ABC", numbers: "123" });
    expect(splitPlate("AB-123-CD")).toEqual({ format: "mercosur", first: "AB", numbers: "123", last: "CD" });
    expect(normalizePlate(" ab.123 cd ")).toBe("AB123CD");
  });
  it("rejects test plates", () => {
    expect(splitPlate("TEMP001")).toBeNull();
    expect(splitPlate("")).toBeNull();
  });
});

describe("matchFine", () => {
  const now = at("2026-12-17T10:00");
  const r = (over: Partial<FineRentalCandidate> & { id: string }): FineRentalCandidate => ({
    status: "finished",
    startAt: at("2026-11-01T10:00"),
    endAt: at("2026-11-05T10:00"),
    handoverAt: null,
    returnedAt: null,
    ...over,
  });

  it("uses the real handover and return times over the scheduled ones", () => {
    const rental = r({ id: "a", handoverAt: at("2026-11-01T12:30"), returnedAt: at("2026-11-05T18:00") });
    expect(rentalPeriod(rental, now)).toEqual({ start: at("2026-11-01T12:30"), end: at("2026-11-05T18:00") });
    // 11:00 del día 1: todavía no se había entregado.
    expect(matchFine({ occurredAt: at("2026-11-01T11:00"), hasTime: true }, [rental], now).rentalId).toBeNull();
    // Devolución tardía: la multa de las 17:00 del día 5 es del cliente.
    expect(matchFine({ occurredAt: at("2026-11-05T17:00"), hasTime: true }, [rental], now).rentalId).toBe("a");
  });

  it("an active rental runs until now", () => {
    const rental = r({ id: "a", status: "active", startAt: at("2026-12-10T10:00"), endAt: at("2026-12-12T10:00"), handoverAt: at("2026-12-10T10:00") });
    expect(matchFine({ occurredAt: at("2026-12-15T09:00"), hasTime: true }, [rental], now).rentalId).toBe("a");
  });

  it("ignores cancelled and reserved rentals", () => {
    const rentals = [r({ id: "c", status: "cancelled" }), r({ id: "x", status: "reserved" })];
    expect(matchFine({ occurredAt: at("2026-11-02T10:00"), hasTime: true }, rentals, now)).toEqual({ rentalId: null, candidates: [] });
  });

  it("a fine without time on a changeover day stays for a person to choose", () => {
    const first = r({ id: "a", returnedAt: at("2026-11-05T10:00") });
    const second = r({ id: "b", startAt: at("2026-11-05T15:00"), endAt: at("2026-11-08T10:00"), handoverAt: at("2026-11-05T15:00") });
    const res = matchFine({ occurredAt: middayOf("2026-11-05"), hasTime: false }, [first, second], now);
    expect(res).toEqual({ rentalId: null, candidates: ["a", "b"] });
    // Con hora, se resuelve.
    expect(matchFine({ occurredAt: at("2026-11-05T16:00"), hasTime: true }, [first, second], now).rentalId).toBe("b");
  });

  it("a day without time covers the whole Mendoza day", () => {
    const w = fineWindow(middayOf("2026-11-05"), false);
    expect(w.from).toEqual(at("2026-11-05T00:00"));
    expect(w.to.getTime()).toBe(at("2026-11-06T00:00").getTime() - 1);
  });
});

describe("parseCiudadResults", () => {
  it("returns nothing on the real «No se encontraron datos» page", () => {
    const html = `<div>Actas de Juzgados de Tránsito</div><div class="nodatafound">No se encontraron datos.</div>`;
    expect(parseCiudadResults(html)).toEqual([]);
  });

  it("reads a report table by its column names", () => {
    const html = `
      <table class="t-Report-report">
        <tr><th>Nro. Acta</th><th>Fecha</th><th>Hora</th><th>Lugar</th><th>Infracción</th><th>Importe</th></tr>
        <tr><td>A-12 345</td><td>05/11/2026</td><td>14:32</td><td>San Martín y Garibaldi</td><td>Semáforo en rojo</td><td>$ 88.900,00</td></tr>
        <tr><td>99</td><td>06/11/2026</td><td></td><td></td><td></td><td></td></tr>
      </table>`;
    const res = parseCiudadResults(html);
    expect(res).toHaveLength(2);
    expect(res[0]).toMatchObject({
      actaNumber: "A-12345",
      dateKey: "2026-11-05",
      time: "14:32",
      place: "San Martín y Garibaldi",
      description: "Semáforo en rojo",
      amount: 88900,
    });
    expect(res[1]).toMatchObject({ actaNumber: "99", dateKey: "2026-11-06", time: null, place: null, amount: null });
  });

  it("refuses to guess when the columns are unknown", () => {
    const html = `<table><tr><th>Foo</th><th>Bar</th></tr><tr><td>1</td><td>2</td></tr></table>`;
    expect(() => parseCiudadResults(html)).toThrow(CiudadFormatError);
  });

  it("refuses a page without the table or the no-data message", () => {
    expect(() => parseCiudadResults("<html><body>Error interno</body></html>")).toThrow(CiudadFormatError);
  });
});

describe("parsers", () => {
  it("amounts and dates", () => {
    expect(parseArsAmount("$ 1.234,56")).toBe(1234.56);
    // v253: un punto con 3 dígitos es separador de miles.
    expect(parseArsAmount("60.000")).toBe(60000);
    expect(parseArsAmount("$ 60.000")).toBe(60000);
    expect(parseArsAmount("1.234.567")).toBe(1234567);
    expect(parseArsAmount("60,000.00")).toBe(60000);
    expect(parseArsAmount("60.000,50")).toBe(60000.5);
    expect(parseArsAmount("45000.50")).toBe(45000.5);
    expect(parseArsAmount("60000")).toBe(60000);
    expect(parseArsAmount("")).toBeNull();
    expect(parseFineDate("5/1/26 9:05")).toEqual({ dateKey: "2026-01-05", time: "09:05" });
    expect(parseFineDate("2026-11-05T14:32")).toEqual({ dateKey: "2026-11-05", time: "14:32" });
    expect(parseFineDate("sin fecha")).toBeNull();
  });
});

describe("parseGuaymallenResults", () => {
  const row = {
    NroActa: "690-2026-A",
    Fecha: "2026-11-05T00:00:00",
    Dominio: "AB 123 CD",
    DescripcionActa: "Estacionamiento prohibido",
    Infraccion: 47,
    ImporteTotal: "45000.50",
    Vencimiento: "2026-12-05T00:00:00",
    CodigoError: "",
  };
  it("no fines", () => {
    expect(parseGuaymallenResults({ success: true, data: [] }, "AB123CD")).toEqual([]);
  });
  it("reads an infraction; a midnight time counts as date only", () => {
    const [f] = parseGuaymallenResults({ success: true, data: [row] }, "AB123CD");
    expect(f).toMatchObject({
      actaNumber: "690-2026-A",
      dateKey: "2026-11-05",
      time: null,
      place: null,
      description: "Estacionamiento prohibido (cód. 47)",
      amount: 45000.5,
    });
    expect(f.raw.Infraccion).toBe("47");
  });
  it("converts a UTC timestamp to Mendoza time", () => {
    expect(parseGuaymallenDate("2026-11-05T17:30:00.000Z")).toEqual({ dateKey: "2026-11-05", time: "14:30" });
    expect(parseGuaymallenDate("2026-11-05T02:00:00Z")).toEqual({ dateKey: "2026-11-04", time: "23:00" });
    expect(parseGuaymallenDate("05/11/2026 09:15")).toEqual({ dateKey: "2026-11-05", time: "09:15" });
  });
  it("reads Guaymallén amounts with a thousands dot", () => {
    const amountOf = (ImporteTotal: unknown) => parseGuaymallenResults({ success: true, data: [{ ...row, ImporteTotal }] }, "AB123CD")[0].amount;
    expect(amountOf("60.000")).toBe(60000);
    expect(amountOf("60000.00")).toBe(60000);
    expect(amountOf(60000)).toBe(60000);
    expect(amountOf("")).toBeNull();
  });
  it("skips rows of another plate", () => {
    expect(parseGuaymallenResults({ success: true, data: [{ ...row, Dominio: "AB123CE" }] }, "AB123CD")).toEqual([]);
  });
  it("never reads an unreadable answer as «no fines»", () => {
    expect(() => parseGuaymallenResults({ success: true, data: [{ ...row, NroActa: "" }] }, "AB123CD")).toThrow(GuaymallenFormatError);
    expect(() => parseGuaymallenResults({ success: true, data: { x: 1 } }, "AB123CD")).toThrow(GuaymallenFormatError);
    expect(() => parseGuaymallenResults({ success: false, error: "Servicio no disponible" }, "AB123CD")).toThrow(/Servicio no disponible/);
  });
});

describe("jurisdictions and months", () => {
  it("automatic jurisdictions are monthly and marked auto", () => {
    for (const key of AUTO_JURISDICTION_KEYS) {
      expect(MONTHLY_JURISDICTIONS.find((j) => j.key === key)?.mode).toBe("auto");
    }
    expect(MONTHLY_JURISDICTIONS.filter((j) => j.mode === "auto").map((j) => j.key).sort()).toEqual([...AUTO_JURISDICTION_KEYS].sort());
    expect(isAutoJurisdiction("guaymallen")).toBe(true);
    expect(isAutoJurisdiction("provincia")).toBe(false);
  });
  it("monthly review excludes «Otra»", () => {
    expect(MONTHLY_JURISDICTIONS.map((j) => j.key)).not.toContain("otra");
    expect(isFineJurisdiction("otra")).toBe(true);
    expect(jurisdictionLabel("ciudad")).toBe("Ciudad de Mendoza");
  });
  it("month keys", () => {
    expect(monthKeyOf("2026-12-17")).toBe("2026-12-01");
    expect(monthLabel("2026-12-01")).toBe("diciembre 2026");
  });
});
