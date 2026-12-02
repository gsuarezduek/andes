import { describe, it, expect } from "vitest";
import { formatMonthDay, inSeason, parseDayMonth, seasonLabelsFor } from "../seasons";

const seasons = [
  { id: "1", label: "Navidad / Año Nuevo", fromMonthDay: "12-24", toMonthDay: "01-02" },
  { id: "2", label: "Vendimia", fromMonthDay: "02-20", toMonthDay: "03-10" },
];

describe("temporada alta", () => {
  it("lee días tipeados", () => {
    expect(parseDayMonth("24/12")).toBe("12-24");
    expect(parseDayMonth("2/1")).toBe("01-02");
    expect(parseDayMonth("29/02")).toBe("02-29");
    expect(parseDayMonth("31/04")).toBeNull();
    expect(parseDayMonth("24-12-2026")).toBe("12-24");
    expect(parseDayMonth("Navidad")).toBeNull();
    expect(formatMonthDay("01-02")).toBe("02/01");
  });
  it("Año Nuevo 24/12–02/01 cruza el año: entra el 01/01 (+30 de hoy, 02/12)", () => {
    expect(seasonLabelsFor("2027-01-01", seasons)).toEqual(["Navidad / Año Nuevo"]);
    expect(inSeason("2026-12-24", seasons[0])).toBe(true);
    expect(inSeason("2027-01-02", seasons[0])).toBe(true);
    expect(inSeason("2027-01-03", seasons[0])).toBe(false);
    expect(inSeason("2026-12-23", seasons[0])).toBe(false);
  });
  it("períodos dentro del año", () => {
    expect(seasonLabelsFor("2027-03-01", seasons)).toEqual(["Vendimia"]);
    expect(seasonLabelsFor("2027-03-11", seasons)).toEqual([]);
    expect(seasonLabelsFor(null, seasons)).toEqual([]);
  });
});
