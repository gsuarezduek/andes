import { describe, it, expect } from "vitest";
import { pickFreeUnit, planUnitAssignment, planWebUnit, type BusySlot } from "@/lib/sync/unit-assignment-plan";

const d = (iso: string) => new Date(iso);
const NOW = d("2026-12-02T12:00:00Z");
const range = { startAt: d("2026-12-10T12:00:00Z"), endAt: d("2026-12-15T12:00:00Z") };
const units = [
  { id: "u2", wpCarIndex: 2 },
  { id: "u1", wpCarIndex: 1 },
  { id: "u3", wpCarIndex: 3 },
];

function slot(vehicleId: string, start: string, end: string, extra: Partial<BusySlot> = {}): BusySlot {
  return { rentalId: `r-${vehicleId}-${start}`, vehicleId, status: "reserved", startAt: d(start), endAt: d(end), ...extra };
}

describe("pickFreeUnit", () => {
  it("elige la unidad libre de número más bajo", () => {
    expect(pickFreeUnit(units, [], range, NOW)).toBe("u1");
  });

  it("saltea las unidades ocupadas en cualquier parte del rango", () => {
    const busy = [slot("u1", "2026-12-14T00:00:00Z", "2026-12-20T00:00:00Z")];
    expect(pickFreeUnit(units, busy, range, NOW)).toBe("u2");
  });

  it("una reserva que termina justo cuando empieza la otra no la bloquea", () => {
    const busy = [slot("u1", "2026-12-05T00:00:00Z", "2026-12-10T12:00:00Z")];
    expect(pickFreeUnit(units, busy, range, NOW)).toBe("u1");
  });

  it("sin unidades libres devuelve null", () => {
    const busy = ["u1", "u2", "u3"].map((u) => slot(u, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z"));
    expect(pickFreeUnit(units, busy, range, NOW)).toBeNull();
  });

  it("un alquiler con la devolución vencida ocupa el auto hasta que vuelva", () => {
    const today = { startAt: d("2026-12-02T15:00:00Z"), endAt: d("2026-12-05T15:00:00Z") };
    const busy = [slot("u1", "2026-11-25T00:00:00Z", "2026-12-01T00:00:00Z", { status: "active" })];
    expect(pickFreeUnit(units, busy, today, NOW)).toBe("u2");
    expect(pickFreeUnit(units, busy, range, NOW)).toBe("u2");
  });

  it("ignora la propia reserva", () => {
    const busy = [slot("u1", "2026-12-10T12:00:00Z", "2026-12-15T12:00:00Z", { rentalId: "self" })];
    expect(pickFreeUnit(units, busy, range, NOW, "self")).toBe("u1");
  });
});

describe("planUnitAssignment", () => {
  it("sin vehículo: asigna la primera unidad libre", () => {
    expect(planUnitAssignment({ vehicleId: null, autoAssigned: false }, units, [], range, NOW)).toEqual({
      vehicleId: "u1",
      autoAssigned: true,
    });
  });

  it("sin vehículo y sin unidades libres: no cambia nada (queda para la alerta)", () => {
    const busy = ["u1", "u2", "u3"].map((u) => slot(u, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z"));
    expect(planUnitAssignment({ vehicleId: null, autoAssigned: false }, units, busy, range, NOW)).toBeNull();
  });

  it("nunca toca una unidad que vino de la web o de un empleado", () => {
    const busy = [slot("u1", "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z")];
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "u1", autoAssigned: false }, units, busy, range, NOW)).toBeNull();
  });

  it("mantiene la unidad automática mientras siga libre", () => {
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "u3", autoAssigned: true }, units, [], range, NOW)).toBeNull();
  });

  it("mueve la unidad automática si otra reserva la ocupó", () => {
    const busy = [slot("u1", "2026-12-12T00:00:00Z", "2026-12-13T00:00:00Z")];
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "u1", autoAssigned: true }, units, busy, range, NOW)).toEqual({
      vehicleId: "u2",
      autoAssigned: true,
    });
  });

  it("saca la unidad automática si ya no queda ninguna libre", () => {
    const busy = ["u1", "u2", "u3"].map((u) => slot(u, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z"));
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "u1", autoAssigned: true }, units, busy, range, NOW)).toEqual({
      vehicleId: null,
      autoAssigned: false,
    });
  });

  it("si la unidad automática ya no es del modelo (cambió en la web), busca otra", () => {
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "otro-modelo", autoAssigned: true }, units, [], range, NOW)).toEqual({
      vehicleId: "u1",
      autoAssigned: true,
    });
  });
});

describe("planWebUnit (v158)", () => {
  const none = { vehicleId: null, autoAssigned: false };

  it("unidad de la web libre: gana la web", () => {
    expect(planWebUnit("u1", none, units, [], range, NOW)).toEqual({ vehicleId: "u1", autoAssigned: false });
  });

  it("ocupada solo por una reserva automática: gana la web (la automática se reubica aparte)", () => {
    const busy = [slot("u1", "2026-12-11T00:00:00Z", "2026-12-12T00:00:00Z", { movable: true })];
    expect(planWebUnit("u1", none, units, busy, range, NOW)).toEqual({ vehicleId: "u1", autoAssigned: false });
  });

  it("ocupada por un alquiler en curso: elige otra unidad libre (caso KWID OE, orden 3433)", () => {
    const busy = [slot("u1", "2026-12-06T14:00:00Z", "2026-12-12T13:15:00Z", { status: "active" })];
    expect(planWebUnit("u1", none, units, busy, range, NOW)).toEqual({ vehicleId: "u2", autoAssigned: true });
  });

  it("ocupada por una reserva de la web o de un empleado: elige otra", () => {
    const busy = [slot("u1", "2026-12-11T00:00:00Z", "2026-12-12T00:00:00Z")];
    expect(planWebUnit("u1", none, units, busy, range, NOW)).toEqual({ vehicleId: "u2", autoAssigned: true });
  });

  it("ocupada y sin otra libre: queda sin vehículo (alerta del Home)", () => {
    const busy = ["u1", "u2", "u3"].map((u) => slot(u, "2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z"));
    expect(planWebUnit("u1", none, units, busy, range, NOW)).toEqual({ vehicleId: null, autoAssigned: false });
  });

  it("si ya tenía la unidad de la web y algo que no se mueve la ocupó, pasa a otra", () => {
    const busy = [slot("u1", "2026-12-11T00:00:00Z", "2026-12-12T00:00:00Z", { status: "active" })];
    expect(planWebUnit("u1", { rentalId: "self", vehicleId: "u1", autoAssigned: false }, units, busy, range, NOW)).toEqual({
      vehicleId: "u2",
      autoAssigned: true,
    });
  });

  it("mantiene la unidad automática que ya tenía mientras siga libre", () => {
    const busy = [slot("u1", "2026-12-11T00:00:00Z", "2026-12-12T00:00:00Z", { status: "active" })];
    expect(planWebUnit("u1", { rentalId: "self", vehicleId: "u3", autoAssigned: true }, units, busy, range, NOW)).toEqual({
      vehicleId: "u3",
      autoAssigned: true,
    });
  });

  it("ignora la propia reserva al ver si la unidad de la web está ocupada", () => {
    const busy = [slot("u1", "2026-12-10T12:00:00Z", "2026-12-15T12:00:00Z", { rentalId: "self" })];
    expect(planWebUnit("u1", { rentalId: "self", vehicleId: "u1", autoAssigned: false }, units, busy, range, NOW)).toEqual({
      vehicleId: "u1",
      autoAssigned: false,
    });
  });

  it("si la unidad de la web vuelve a quedar libre, vuelve a ella", () => {
    expect(planWebUnit("u1", { rentalId: "self", vehicleId: "u2", autoAssigned: true }, units, [], range, NOW)).toEqual({
      vehicleId: "u1",
      autoAssigned: false,
    });
  });
});
