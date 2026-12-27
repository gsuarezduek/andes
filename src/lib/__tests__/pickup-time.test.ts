import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc as at } from "@/lib/datetime";
import {
  durationLabel,
  earlyPickupCharge,
  parsePickupTime,
  pickupChangeNote,
  pickupDiffers,
  pickupPeriod,
  pickupTimeIssue,
} from "@/lib/pickup-time";

const agreed = at("2026-12-27T14:00");
const noon = at("2026-12-27T12:00");
const endAt = at("2026-12-30T14:00");
const rate = { dailyRate: 100_000, extraHourPercent: 20 };

describe("earlyPickupCharge", () => {
  it("caso real: pactado 14, salió 12, devolución 14 → 2 horas extra", () => {
    expect(earlyPickupCharge({ agreed, actual: noon, endAt, contractDays: 3, ...rate })).toBe(40_000);
  });
  it("una hora empezada cuenta entera", () => {
    expect(earlyPickupCharge({ agreed, actual: at("2026-12-27T12:55"), endAt, contractDays: 3, ...rate })).toBe(40_000);
  });
  it("desde 5 horas se cobra el día", () => {
    expect(earlyPickupCharge({ agreed, actual: at("2026-12-27T08:00"), endAt, contractDays: 3, ...rate })).toBe(100_000);
  });
  it("0 si entra en los días contratados", () => {
    // Pactado 3 días menos 4 h (se cobran 3): 2 h antes sigue siendo 3.
    expect(earlyPickupCharge({ agreed, actual: noon, endAt: at("2026-12-30T10:00"), contractDays: 3, ...rate })).toBe(0);
    // La web cobró 4 días por 3 d 2 h: las 2 h de más ya están pagas.
    expect(earlyPickupCharge({ agreed, actual: noon, endAt: at("2026-12-30T16:00"), contractDays: 4, ...rate })).toBe(0);
  });
  it("0 si salió después; null sin tarifa; un día sin % de hora extra", () => {
    expect(earlyPickupCharge({ agreed, actual: at("2026-12-27T16:00"), endAt, ...rate })).toBe(0);
    expect(earlyPickupCharge({ agreed, actual: noon, endAt, extraHourPercent: 20 })).toBeNull();
    expect(earlyPickupCharge({ agreed, actual: noon, endAt, dailyRate: 100_000 })).toBe(100_000);
  });
});

describe("validación y período", () => {
  it("pregunta recién a partir de más de 30 minutos", () => {
    expect(pickupDiffers(agreed, at("2026-12-27T13:30"))).toBe(false);
    expect(pickupDiffers(agreed, at("2026-12-27T13:29"))).toBe(true);
    expect(pickupDiffers(agreed, at("2026-12-27T14:31"))).toBe(true);
  });
  it("rechaza una hora futura, posterior a la devolución o con el año a medio tipear", () => {
    const now = at("2026-12-27T12:10");
    expect(pickupTimeIssue(noon, agreed, endAt, now)).toBeNull();
    expect(pickupTimeIssue(at("2026-12-27T13:00"), agreed, endAt, now)).toMatch(/futura/);
    expect(pickupTimeIssue(endAt, agreed, endAt, at("2026-12-31T10:00"))).toMatch(/anterior a la devolución/);
    expect(pickupTimeIssue(at("0202-12-27T12:00"), agreed, endAt, now)).toMatch(/Revisá/);
  });
  it("adelantar la devolución la corre lo mismo; un retiro tarde nunca la mueve", () => {
    expect(pickupPeriod(agreed, endAt, noon, "shift")).toEqual({ startAt: noon, endAt: at("2026-12-30T12:00") });
    expect(pickupPeriod(agreed, endAt, noon, "keep").endAt).toEqual(endAt);
    expect(pickupPeriod(agreed, endAt, at("2026-12-27T16:00"), "shift").endAt).toEqual(endAt);
  });
  it("parsePickupTime tolera texto vacío o a medio tipear", () => {
    expect(parsePickupTime("")).toBeNull();
    expect(parsePickupTime("2026-12-")).toBeNull();
    expect(parsePickupTime("2026-12-27T12:00")).toEqual(noon);
  });
  it("etiquetas y nota", () => {
    expect(durationLabel(-115)).toBe("1 h 55 min");
    expect(durationLabel(1560)).toBe("1 d 2 h");
    const note = pickupChangeNote({ agreed, actual: noon, endAt, nextEndAt: endAt });
    expect(note).toContain("2 h antes");
    expect(note).toContain("Sin cargo");
    expect(pickupChangeNote({ agreed, actual: noon, endAt, nextEndAt: endAt, chargeLabel: "$ 40.000" })).toContain("$ 40.000");
  });
});
