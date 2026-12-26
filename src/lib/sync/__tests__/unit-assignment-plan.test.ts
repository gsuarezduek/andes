import { describe, it, expect } from "vitest";
import {
  pickFreeUnit,
  planUnitAssignment,
  planWebUnit,
  relocationReason,
  syncChangeReason,
  type BusySlot,
} from "@/lib/sync/unit-assignment-plan";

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

  it("un alquiler con la devolución vencida ocupa el auto solo las próximas 24 h (v192)", () => {
    // NOW = 02/12 12:00; la devolución venció el 01/12.
    const busy = [slot("u1", "2026-11-25T00:00:00Z", "2026-12-01T00:00:00Z", { status: "active" })];
    const today = { startAt: d("2026-12-02T15:00:00Z"), endAt: d("2026-12-05T15:00:00Z") };
    const tomorrowMorning = { startAt: d("2026-12-03T11:59:00Z"), endAt: d("2026-12-04T11:00:00Z") };
    const afterTheMargin = { startAt: d("2026-12-03T12:00:00Z"), endAt: d("2026-12-04T12:00:00Z") };
    expect(pickFreeUnit(units, busy, today, NOW)).toBe("u2");
    expect(pickFreeUnit(units, busy, tomorrowMorning, NOW)).toBe("u2");
    expect(pickFreeUnit(units, busy, afterTheMargin, NOW)).toBe("u1");
    // Una reserva de una semana después ya no se mueve por el atraso.
    expect(pickFreeUnit(units, busy, range, NOW)).toBe("u1");
  });

  it("el margen avanza con cada corrida mientras no se registre la devolución", () => {
    const busy = [slot("u1", "2026-11-25T00:00:00Z", "2026-12-01T00:00:00Z", { status: "active" })];
    expect(pickFreeUnit(units, busy, range, d("2026-12-09T13:00:00Z"))).toBe("u2");
  });

  it("caso KWID OE: con un minuto de atraso no mueve las reservas de enero (v192)", () => {
    const now = d("2026-12-12T13:16:00Z");
    const clara = [slot("u1", "2026-12-06T14:00:00Z", "2026-12-12T13:15:00Z", { status: "active", rentalId: "3417" })];
    const r3450 = { startAt: d("2026-12-13T12:30:00Z"), endAt: d("2026-12-14T12:30:00Z") };
    const r3425 = { startAt: d("2027-01-10T19:30:00Z"), endAt: d("2027-01-12T18:00:00Z") };
    expect(planWebUnit("u1", { vehicleId: null, autoAssigned: false }, units, clara, r3450, now).vehicleId).toBe("u2");
    expect(planWebUnit("u1", { vehicleId: null, autoAssigned: false }, units, clara, r3425, now)).toEqual({
      vehicleId: "u1",
      autoAssigned: false,
    });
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

describe("syncChangeReason / relocationReason (v187)", () => {
  const auto = (vehicleId: string | null) => ({ vehicleId, autoAssigned: vehicleId != null });

  it("unidad de la web tomada", () => {
    expect(syncChangeReason({ webUnitId: "u1", previousVehicleId: null, target: { vehicleId: "u1", autoAssigned: false } })).toBe(
      "Unidad elegida en la web.",
    );
    expect(syncChangeReason({ webUnitId: "u1", previousVehicleId: "u2", target: { vehicleId: "u1", autoAssigned: false } })).toBe(
      "La web le asignó otra unidad a la orden.",
    );
  });

  it("vuelve a la unidad de la web desde una del sync: no dice que la web la cambió", () => {
    expect(
      syncChangeReason({
        webUnitId: "u1",
        previousVehicleId: "u2",
        previousAutoAssigned: true,
        target: { vehicleId: "u1", autoAssigned: false },
      }),
    ).toBe("Pasó a la unidad que eligió la web (está libre).");
  });

  it("unidad de la web ocupada: nombra la unidad y dice si hubo otra libre", () => {
    expect(
      syncChangeReason({ webUnitId: "u1", webUnitLabel: "KWID OE · AI594OE", previousVehicleId: null, target: auto("u2") }),
    ).toBe(
      "La unidad que eligió la web (KWID OE · AI594OE) está ocupada en Andes por un alquiler, un service o una reserva fija: se eligió otra libre del modelo.",
    );
    expect(syncChangeReason({ webUnitId: "u1", previousVehicleId: "u1", target: auto(null) })).toContain(
      "no queda otra libre del modelo en esas fechas.",
    );
  });

  it("asignación automática sin unidad de la web", () => {
    expect(syncChangeReason({ webUnitId: null, previousVehicleId: null, target: auto("u1") })).toBe(
      "Asignada automáticamente: primera unidad libre del modelo.",
    );
    expect(syncChangeReason({ webUnitId: null, previousVehicleId: "u1", target: auto("u2") })).toContain("dejó de estar libre");
    expect(syncChangeReason({ webUnitId: null, previousVehicleId: "u1", target: auto(null) })).toBe(
      "No queda ninguna unidad libre del modelo en esas fechas.",
    );
  });

  it("reubicación por una orden de la web", () => {
    expect(relocationReason(3433, "u2")).toBe("La web le dio esta unidad a la orden 3433: se pasó a otra libre del modelo.");
    expect(relocationReason(null, null)).toBe(
      "La web le dio esta unidad a otra orden: no queda otra libre del modelo en esas fechas.",
    );
  });
});

describe("auto que no volvió: el sync no deja la reserva sin auto (v288)", () => {
  // Caso real (25/12, orden 3542): el único Jeep Renegade seguía con un
  // alquiler manual vencido a las 13:15, y la corrida de las 13:15 le sacó el
  // auto a la reserva que retiraba al día siguiente a las 11:00.
  const jeep = [{ id: "jeep", wpCarIndex: 1 }];
  const now = d("2026-12-25T16:15:26Z");
  const shely = [slot("jeep", "2026-12-24T16:15:00Z", "2026-12-25T16:15:00Z", { status: "active", rentalId: "shely" })];
  const giacoboni = { startAt: d("2026-12-26T14:00:00Z"), endAt: d("2026-12-28T10:00:00Z") };

  it("caso Jeep: la unidad de la web queda en la reserva", () => {
    expect(planWebUnit("jeep", { rentalId: "self", vehicleId: "jeep", autoAssigned: true }, jeep, shely, giacoboni, now)).toEqual({
      vehicleId: "jeep",
      autoAssigned: false,
      pendingReturn: true,
    });
    expect(planWebUnit("jeep", { rentalId: "self", vehicleId: null, autoAssigned: false }, jeep, shely, giacoboni, now)).toEqual({
      vehicleId: "jeep",
      autoAssigned: false,
      pendingReturn: true,
    });
  });

  it("con otra unidad libre de verdad, sigue pasándola a esa (v192)", () => {
    const two = [...jeep, { id: "jeep2", wpCarIndex: 2 }];
    expect(planWebUnit("jeep", { rentalId: "self", vehicleId: null, autoAssigned: false }, two, shely, giacoboni, now)).toEqual({
      vehicleId: "jeep2",
      autoAssigned: true,
    });
  });

  it("si además la ocupa algo que no es un atraso, queda sin auto como antes", () => {
    const busy = [...shely, slot("jeep", "2026-12-27T00:00:00Z", "2026-12-27T20:00:00Z")];
    expect(planWebUnit("jeep", { rentalId: "self", vehicleId: null, autoAssigned: false }, jeep, busy, giacoboni, now)).toEqual({
      vehicleId: null,
      autoAssigned: false,
    });
  });

  it("sin unidad de la web: mantiene la automática y asigna la que espera el auto", () => {
    expect(planUnitAssignment({ rentalId: "self", vehicleId: "jeep", autoAssigned: true }, jeep, shely, giacoboni, now)).toBeNull();
    expect(planUnitAssignment({ rentalId: "self", vehicleId: null, autoAssigned: false }, jeep, shely, giacoboni, now)).toEqual({
      vehicleId: "jeep",
      autoAssigned: true,
      pendingReturn: true,
    });
  });

  it("el historial explica por qué tiene un auto ocupado", () => {
    expect(
      syncChangeReason({ webUnitId: null, previousVehicleId: null, target: { vehicleId: "jeep", autoAssigned: true, pendingReturn: true } }),
    ).toBe("Asignada automáticamente: no queda otra libre del modelo y esta espera un auto con la devolución vencida (aviso en el Home).");
  });
});
