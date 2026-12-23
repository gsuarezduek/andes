import { describe, it, expect } from "vitest";
import {
  assignLanes,
  centerOffsetDays,
  daysInMonth,
  normalizeMonth,
  seasonsForDay,
  seasonsForDayAndCar,
  shiftMonth,
  type CalendarBar,
} from "@/lib/calendar";

const at = (iso: string) => new Date(`${iso}T12:00:00Z`); // 09:00 Mendoza, evita bordes de medianoche

describe("centerOffsetDays", () => {
  it("31 días (default): 35% antes de hoy, 65% después", () => {
    expect(centerOffsetDays(31)).toBe(11); // 11 antes + hoy + 19 después
  });

  it("7 días (semana): 35% antes, 65% después", () => {
    expect(centerOffsetDays(7)).toBe(2); // 2 antes + hoy + 4 después
  });

  it("cantidad par: redondea al entero más cercano", () => {
    expect(centerOffsetDays(30)).toBe(10); // 10 antes + hoy + 19 después
  });

  it("1 día: no hay ventana alrededor, solo hoy", () => {
    expect(centerOffsetDays(1)).toBe(0);
  });
});

describe("normalizeMonth", () => {
  it("acepta un \"YYYY-MM\" válido", () => {
    expect(normalizeMonth("2026-09")).toBe("2026-09");
  });

  it("rechaza mes fuera de rango", () => {
    expect(normalizeMonth("2026-13")).toBeNull();
    expect(normalizeMonth("2026-00")).toBeNull();
  });

  it("rechaza formato inválido o vacío", () => {
    expect(normalizeMonth("2026-9")).toBeNull();
    expect(normalizeMonth("no-es-un-mes")).toBeNull();
    expect(normalizeMonth(undefined)).toBeNull();
  });
});

describe("daysInMonth", () => {
  it("meses de 31/30/28 días", () => {
    expect(daysInMonth("2026-01")).toBe(31);
    expect(daysInMonth("2026-04")).toBe(30);
    expect(daysInMonth("2026-02")).toBe(28);
  });

  it("febrero bisiesto", () => {
    expect(daysInMonth("2028-02")).toBe(29);
  });
});

describe("shiftMonth", () => {
  it("suma y resta meses dentro del mismo año", () => {
    expect(shiftMonth("2026-06", 1)).toBe("2026-07");
    expect(shiftMonth("2026-06", -1)).toBe("2026-05");
  });

  it("cruza de diciembre a enero del año siguiente", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("cruza de enero a diciembre del año anterior", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
});

function bar(rentalId: string, startIndex: number, span: number): CalendarBar {
  return {
    rentalId,
    startIndex,
    span,
    clientName: rentalId,
    status: "reserved",
    confirmed: true,
    note: null,
    extraDrivers: [],
    startAt: new Date(),
    endAt: new Date(),
    bookingModel: null,
    pickupPlace: null,
    returnPlace: null,
    pickupPlaceCode: null,
    returnPlaceCode: null,
    activeNotes: [],
    lane: 0,
    paymentAccent: null,
    balance: 0,
    balanceCurrency: "ars",
    verified: false,
    verifiedAt: null,
    verifiedByName: null,
  };
}

describe("assignLanes", () => {
  it("sin solapamientos: todas quedan en el carril 0", () => {
    const { bars, laneCount } = assignLanes([bar("a", 0, 2), bar("b", 3, 2), bar("c", 6, 1)]);
    expect(laneCount).toBe(1);
    expect(bars.map((b) => b.lane)).toEqual([0, 0, 0]);
  });

  it("dos que se solapan: la segunda pasa al carril 1", () => {
    const { bars, laneCount } = assignLanes([bar("a", 0, 5), bar("b", 2, 5)]);
    expect(laneCount).toBe(2);
    const byId = Object.fromEntries(bars.map((b) => [b.rentalId, b.lane]));
    expect(byId.a).toBe(0);
    expect(byId.b).toBe(1);
  });

  it("apenas se tocan en el borde (fin = inicio del otro): comparten carril", () => {
    // "a" ocupa columnas 0-2 (startIndex 0, span 3 → endIndex 2); "b" arranca en 3: no comparten columna.
    const { bars, laneCount } = assignLanes([bar("a", 0, 3), bar("b", 3, 2)]);
    expect(laneCount).toBe(1);
    expect(bars.every((b) => b.lane === 0)).toBe(true);
  });

  it("tres solapadas entre sí: usan 3 carriles", () => {
    const { laneCount } = assignLanes([bar("a", 0, 5), bar("b", 1, 5), bar("c", 2, 5)]);
    expect(laneCount).toBe(3);
  });

  it("libera el carril de una barra ya terminada para una posterior", () => {
    // "a" y "b" se solapan (carriles 0 y 1); "c" arranca después de que "a" terminó → reusa el carril 0.
    const { bars, laneCount } = assignLanes([bar("a", 0, 2), bar("b", 1, 5), bar("c", 3, 2)]);
    expect(laneCount).toBe(2);
    const byId = Object.fromEntries(bars.map((b) => [b.rentalId, b.lane]));
    expect(byId.a).toBe(0);
    expect(byId.b).toBe(1);
    expect(byId.c).toBe(0);
  });
});

describe("seasonsForDay", () => {
  // 18-jul → 2-ago 2026, +15% (mismos valores verificados en rates.test.ts).
  const SEASONS = [{ fromSeconds: 17_107_200, toSeconds: 18_403_200, year: 2026, diffPercent: 15 }];

  it("día fuera de la temporada → []", () => {
    expect(seasonsForDay(SEASONS, at("2026-07-15"))).toEqual([]);
  });

  it("día dentro de la temporada → la devuelve con el rango real", () => {
    expect(seasonsForDay(SEASONS, at("2026-07-20"))).toEqual([
      { diffPercent: 15, from: "2026-07-18", to: "2026-08-02" },
    ]);
  });

  it("mismo rango pero otro año (temporada con year fijo) → []", () => {
    expect(seasonsForDay(SEASONS, at("2027-07-20"))).toEqual([]);
  });

  it("dos temporadas activas el mismo día → devuelve ambas", () => {
    const overlapping = [
      { fromSeconds: 17_107_200, toSeconds: 18_403_200, year: 2026, diffPercent: 15 },
      { fromSeconds: 17_107_200, toSeconds: 18_403_200, year: null, diffPercent: 30 },
    ];
    expect(seasonsForDay(overlapping, at("2026-07-20"))).toEqual([
      { diffPercent: 15, from: "2026-07-18", to: "2026-08-02" },
      { diffPercent: 30, from: "2026-07-18", to: "2026-08-02" },
    ]);
  });

  // 1-dic → 31-ene, recurrente: cruza fin de año (`toSeconds` < `fromSeconds`).
  const YEAR_END = [{ fromSeconds: 28_857_600, toSeconds: 2_592_000, year: null, diffPercent: 20 }];

  it("temporada que cruza fin de año: se ve en diciembre con el rango completo", () => {
    expect(seasonsForDay(YEAR_END, at("2026-12-15"))).toEqual([
      { diffPercent: 20, from: "2026-12-01", to: "2027-01-31" },
    ]);
  });

  it("temporada que cruza fin de año: también se ve en enero, mismo rango", () => {
    expect(seasonsForDay(YEAR_END, at("2027-01-15"))).toEqual([
      { diffPercent: 20, from: "2026-12-01", to: "2027-01-31" },
    ]);
  });

  it("temporada que cruza fin de año: no se ve en noviembre ni en febrero", () => {
    expect(seasonsForDay(YEAR_END, at("2026-11-30"))).toEqual([]);
    expect(seasonsForDay(YEAR_END, at("2027-02-01"))).toEqual([]);
  });
});

describe("seasonsForDayAndCar", () => {
  // Misma temporada que arriba (18-jul → 2-ago 2026, +15%), pero solo aplica
  // a los modelos wpCarId 5 y 25 (mismo formato que guarda el sync: Int[]).
  const SEASONS = [{ fromSeconds: 17_107_200, toSeconds: 18_403_200, year: 2026, diffPercent: 15, carIds: [5, 25] }];

  it("auto incluido en carIds y día dentro de la temporada → la devuelve", () => {
    expect(seasonsForDayAndCar(SEASONS, at("2026-07-20"), 25)).toEqual([
      { diffPercent: 15, from: "2026-07-18", to: "2026-08-02" },
    ]);
  });

  it("auto NO incluido en carIds → [] aunque el día esté en temporada", () => {
    expect(seasonsForDayAndCar(SEASONS, at("2026-07-20"), 8)).toEqual([]);
  });

  it("sin wpCarId (auto no mapeado a VikRentCar) → [] siempre", () => {
    expect(seasonsForDayAndCar(SEASONS, at("2026-07-20"), null)).toEqual([]);
  });

  it("día fuera de la temporada → [] aunque el auto esté incluido", () => {
    expect(seasonsForDayAndCar(SEASONS, at("2026-07-15"), 5)).toEqual([]);
  });

  it("temporada que cruza fin de año: se ve igual en diciembre y en enero", () => {
    const yearEnd = [{ fromSeconds: 28_857_600, toSeconds: 2_592_000, year: null, diffPercent: 20, carIds: [5] }];
    expect(seasonsForDayAndCar(yearEnd, at("2026-12-20"), 5)).toEqual([
      { diffPercent: 20, from: "2026-12-01", to: "2027-01-31" },
    ]);
    expect(seasonsForDayAndCar(yearEnd, at("2027-01-20"), 5)).toEqual([
      { diffPercent: 20, from: "2026-12-01", to: "2027-01-31" },
    ]);
  });
});
