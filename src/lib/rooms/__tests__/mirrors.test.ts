import { describe, expect, it } from "vitest";
import { findMirroredIds, type MirrorCandidate } from "../mirrors";

function make(overrides: Partial<MirrorCandidate> & Pick<MirrorCandidate, "id">): MirrorCandidate {
  return {
    roomId: "room-1",
    source: "airbnb",
    startDate: "2026-10-10",
    endDate: "2026-10-15",
    isBlock: false,
    status: "confirmed",
    externalLabel: null,
    createdAt: new Date("2026-10-01"),
    ...overrides,
  };
}

describe("findMirroredIds", () => {
  it("oculta el bloqueo de Airbnb cuando coincide exacto con una reserva de Booking", () => {
    const real = make({ id: "booking-real", source: "booking", startDate: "2026-10-10", endDate: "2026-10-15" });
    const block = make({
      id: "airbnb-block",
      source: "airbnb",
      isBlock: true,
      externalLabel: "Airbnb (Not available)",
      startDate: "2026-10-10",
      endDate: "2026-10-15",
    });
    expect(findMirroredIds([real, block])).toEqual(new Set(["airbnb-block"]));
  });

  it("oculta el bloqueo de Airbnb aunque el buffer de limpieza corra las fechas un día", () => {
    const real = make({ id: "booking-real", source: "booking", startDate: "2026-10-10", endDate: "2026-10-15" });
    const block = make({
      id: "airbnb-block",
      source: "airbnb",
      isBlock: true,
      externalLabel: "Airbnb (Not available)",
      startDate: "2026-10-09",
      endDate: "2026-10-16",
    });
    expect(findMirroredIds([real, block])).toEqual(new Set(["airbnb-block"]));
  });

  it("oculta el rótulo genérico 'CLOSED - Not available' de Booking cuando refleja una reserva real de Airbnb", () => {
    const real = make({ id: "airbnb-real", source: "airbnb", startDate: "2026-10-10", endDate: "2026-10-15" });
    const reflected = make({
      id: "booking-closed",
      source: "booking",
      isBlock: false,
      externalLabel: "CLOSED - Not available",
      startDate: "2026-10-11",
      endDate: "2026-10-15",
    });
    expect(findMirroredIds([real, reflected])).toEqual(new Set(["booking-closed"]));
  });

  it("NO oculta dos reservas reales que se solapan entre canales distintos (posible overbooking)", () => {
    const a = make({ id: "a", source: "airbnb", startDate: "2026-10-10", endDate: "2026-10-15" });
    const b = make({ id: "b", source: "booking", startDate: "2026-10-12", endDate: "2026-10-18" });
    expect(findMirroredIds([a, b])).toEqual(new Set());
  });

  it("NO oculta reservas que se solapan del mismo canal", () => {
    const a = make({ id: "a", source: "airbnb", isBlock: true, externalLabel: "Not available", startDate: "2026-10-10", endDate: "2026-10-15" });
    const b = make({ id: "b", source: "airbnb", startDate: "2026-10-12", endDate: "2026-10-18" });
    expect(findMirroredIds([a, b])).toEqual(new Set());
  });

  it("NO oculta reservas de distinto canal que no se solapan", () => {
    const a = make({ id: "a", source: "airbnb", isBlock: true, externalLabel: "Not available", startDate: "2026-10-10", endDate: "2026-10-15" });
    const b = make({ id: "b", source: "booking", startDate: "2026-10-20", endDate: "2026-10-25" });
    expect(findMirroredIds([a, b])).toEqual(new Set());
  });

  it("ignora las canceladas", () => {
    const real = make({ id: "booking-real", source: "booking", startDate: "2026-10-10", endDate: "2026-10-15" });
    const block = make({
      id: "airbnb-block",
      source: "airbnb",
      isBlock: true,
      status: "cancelled",
      externalLabel: "Airbnb (Not available)",
      startDate: "2026-10-10",
      endDate: "2026-10-15",
    });
    expect(findMirroredIds([real, block])).toEqual(new Set());
  });

  it("une transitivamente un grupo de 3 que se solapan en cadena", () => {
    const a = make({ id: "a", source: "booking", startDate: "2026-10-10", endDate: "2026-10-13" });
    const bridge = make({
      id: "bridge",
      source: "airbnb",
      isBlock: true,
      externalLabel: "Not available",
      startDate: "2026-10-12",
      endDate: "2026-10-16",
    });
    const c = make({
      id: "c",
      source: "other",
      isBlock: true,
      externalLabel: "Not available",
      startDate: "2026-10-15",
      endDate: "2026-10-18",
    });
    const hidden = findMirroredIds([a, bridge, c]);
    expect(hidden.has("bridge")).toBe(true);
    expect(hidden.has("c")).toBe(true);
    expect(hidden.has("a")).toBe(false);
  });

  it("una estadía con datos cargados nunca se oculta, aunque se pise con una manual (caso real)", () => {
    // Sofía (Booking, con nombre y cobro) 13→15; Lucas (manual) 14→15; el
    // reflejo "CLOSED" de Booking y los bloqueos diarios de Airbnb alrededor.
    const sofia = make({ id: "sofia", source: "booking", startDate: "2026-11-13", endDate: "2026-11-15", externalLabel: "CLOSED - Not available", claimed: true });
    const lucas = make({ id: "lucas", source: "manual", startDate: "2026-11-14", endDate: "2026-11-15", claimed: true });
    const closed = make({ id: "closed", source: "booking", startDate: "2026-11-14", endDate: "2026-11-15", externalLabel: "CLOSED - Not available" });
    const block = make({ id: "block", source: "airbnb", isBlock: true, externalLabel: "Airbnb (Not available)", startDate: "2026-11-13", endDate: "2026-11-14" });
    expect(findMirroredIds([sofia, lucas, closed, block])).toEqual(new Set(["closed", "block"]));
  });

  it("sin datos cargados en el grupo, sigue mostrando solo la más real", () => {
    const closed = make({ id: "closed", source: "booking", externalLabel: "CLOSED - Not available" });
    const block = make({ id: "block", source: "airbnb", isBlock: true, externalLabel: "Airbnb (Not available)" });
    expect(findMirroredIds([closed, block])).toEqual(new Set(["block"]));
  });

  // Caso real (v169): Booking une la reserva 2→9 y su extensión 9→28 en un solo
  // evento, y como solo exporta desde mañana, cada día llega uno nuevo
  // ("6→28", "7→28"…). La primera tiene nombre y cobro; la extensión no.
  const closed = { source: "booking", externalLabel: "CLOSED - Not available" } as const;
  const daily = (day: string) =>
    make({ id: `airbnb-${day}`, source: "airbnb", isBlock: true, externalLabel: "Airbnb (Not available)", startDate: day, endDate: day });

  it("NO oculta la extensión que Booking une a una estadía con datos (caso real)", () => {
    const first = make({ id: "first", ...closed, startDate: "2026-12-02", endDate: "2026-12-09", claimed: true, createdAt: new Date("2026-12-01") });
    const tail1 = make({ id: "tail-1", ...closed, startDate: "2026-12-04", endDate: "2026-12-09", createdAt: new Date("2026-12-03") });
    const merged = make({ id: "merged", ...closed, startDate: "2026-12-06", endDate: "2026-12-28", createdAt: new Date("2026-12-05") });
    const merged2 = make({ id: "merged-2", ...closed, startDate: "2026-12-07", endDate: "2026-12-28", createdAt: new Date("2026-12-06") });
    const merged3 = make({ id: "merged-3", ...closed, startDate: "2026-12-10", endDate: "2026-12-28", createdAt: new Date("2026-12-09") });
    const block = { ...daily("2026-12-06"), endDate: "2026-12-07" };
    const hidden = findMirroredIds([first, tail1, merged, merged2, merged3, block]);
    expect(hidden.has("merged")).toBe(false);
    expect(hidden).toEqual(new Set(["tail-1", "merged-2", "merged-3", block.id]));
  });

  it("con la extensión ya cargada, el evento unido de Booking vuelve a quedar oculto", () => {
    const first = make({ id: "first", ...closed, startDate: "2026-12-02", endDate: "2026-12-09", claimed: true });
    const second = make({ id: "second", ...closed, startDate: "2026-12-09", endDate: "2026-12-28", claimed: true });
    const merged = make({ id: "merged", ...closed, startDate: "2026-12-06", endDate: "2026-12-28" });
    const block = { ...daily("2026-12-09"), endDate: "2026-12-10" };
    expect(findMirroredIds([first, second, merged, block])).toEqual(new Set(["merged", block.id]));
  });

  it("sigue ocultando los recortes diarios de una estadía con datos (caso real de noviembre)", () => {
    const first = make({ id: "first", ...closed, startDate: "2026-11-12", endDate: "2026-11-20", claimed: true, createdAt: new Date("2026-11-05") });
    const tails = ["13", "14", "15", "19"].map((d, i) =>
      make({ id: `tail-${d}`, ...closed, startDate: `2026-11-${d}`, endDate: "2026-11-20", createdAt: new Date(`2026-11-${12 + i}`) }),
    );
    const block = { ...daily("2026-11-19"), endDate: "2026-11-20" };
    expect(findMirroredIds([first, ...tails, block])).toEqual(new Set([...tails.map((t) => t.id), block.id]));
  });

  it("NO oculta un 'CLOSED' de Booking que se extiende mucho más allá de una reserva de Airbnb", () => {
    const airbnb = make({ id: "airbnb-real", source: "airbnb", startDate: "2026-10-10", endDate: "2026-10-15" });
    const long = make({ id: "booking-long", ...closed, startDate: "2026-10-12", endDate: "2026-10-25" });
    expect(findMirroredIds([airbnb, long])).toEqual(new Set());
  });

  it("oculta el reflejo con hasta 2 noches de margen alrededor, no con 3", () => {
    const real = make({ id: "real", source: "airbnb", startDate: "2026-10-10", endDate: "2026-10-15" });
    const two = make({ id: "two", ...closed, startDate: "2026-10-09", endDate: "2026-10-16" });
    expect(findMirroredIds([real, two])).toEqual(new Set(["two"]));
    const three = make({ id: "three", ...closed, startDate: "2026-10-09", endDate: "2026-10-17" });
    expect(findMirroredIds([real, three])).toEqual(new Set());
  });
});
