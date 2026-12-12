import { describe, it, expect } from "vitest";
import { planRentalWebHold, rentalWebHoldStatus, webHoldVisibility, type HoldPublished, type HoldRental } from "../core";

const now = new Date("2026-12-12T12:00:00Z");
const start = new Date("2026-12-20T13:00:00Z");
const end = new Date("2026-12-23T13:00:00Z");

function rental(over: Partial<NonNullable<HoldRental>> = {}): HoldRental {
  return {
    status: "reserved",
    startAt: start,
    endAt: end,
    wpBookingId: null,
    vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 2 },
    ...over,
  };
}

const nothing: HoldPublished = {
  wpOrderId: null,
  publishedCarId: null,
  publishedCarIndex: null,
  publishedStartAt: null,
  publishedEndAt: null,
};
const published: HoldPublished = {
  wpOrderId: 3700,
  publishedCarId: 5,
  publishedCarIndex: 2,
  publishedStartAt: start,
  publishedEndAt: end,
};

describe("planRentalWebHold", () => {
  it("crea la orden en el auto y la unidad de la reserva", () => {
    expect(planRentalWebHold(rental(), nothing, now)).toEqual({
      action: "create",
      idcar: 5,
      carindex: 2,
      startAt: start,
      endAt: end,
    });
  });

  it("no hace nada si la web ya tiene lo mismo", () => {
    expect(planRentalWebHold(rental(), published, now)).toEqual({ action: "none" });
  });

  it("actualiza si cambiaron las fechas", () => {
    const later = new Date("2026-12-25T13:00:00Z");
    expect(planRentalWebHold(rental({ endAt: later }), published, now)).toMatchObject({ action: "update", endAt: later });
  });

  it("mueve la orden si cambió el auto o la unidad", () => {
    const otherUnit = rental({ vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 3 } });
    expect(planRentalWebHold(otherUnit, published, now)).toMatchObject({ action: "move", idcar: 5, carindex: 3 });
    const otherModel = rental({ vehicle: { ownership: "own", wpCarId: 8, wpCarIndex: null } });
    expect(planRentalWebHold(otherModel, published, now)).toMatchObject({ action: "move", idcar: 8, carindex: null });
  });

  it("libera la orden si la reserva se canceló, se borró o se quedó sin auto", () => {
    expect(planRentalWebHold(rental({ status: "cancelled" }), published, now)).toMatchObject({ action: "release" });
    expect(planRentalWebHold(null, published, now)).toEqual({ action: "release", reason: "Se borró la reserva." });
    expect(planRentalWebHold(rental({ vehicle: null }), published, now)).toMatchObject({ action: "release" });
  });

  it("libera la orden si se pasó a un auto de tercero o fuera de la web", () => {
    const thirdParty = rental({ vehicle: { ownership: "third_party", wpCarId: null, wpCarIndex: null } });
    expect(planRentalWebHold(thirdParty, published, now)).toEqual({ action: "release", reason: "El auto no está en la web." });
  });

  it("libera la orden de Andes si la reserva ya tiene su propia orden de la web (fusionada)", () => {
    expect(planRentalWebHold(rental({ wpBookingId: 3500 }), published, now)).toMatchObject({ action: "release" });
  });

  it("no publica lo que no va a la web, y dice por qué", () => {
    expect(planRentalWebHold(rental({ vehicle: null }), nothing, now)).toEqual({
      action: "skip",
      reason: "Sin auto asignado: se bloquea en la web cuando se le asigne uno.",
    });
    expect(planRentalWebHold(rental({ status: "cancelled" }), nothing, now)).toMatchObject({ action: "skip" });
  });

  it("no toca lo que ya terminó", () => {
    const past = rental({ startAt: new Date("2026-12-01T13:00:00Z"), endAt: new Date("2026-12-05T13:00:00Z") });
    expect(planRentalWebHold(past, published, now)).toEqual({ action: "none" });
    expect(planRentalWebHold(past, nothing, now)).toMatchObject({ action: "skip" });
    expect(planRentalWebHold(rental({ status: "finished" }), published, now)).toEqual({ action: "none" });
  });

  it("sigue ocupando la web mientras el auto está en service o entregado", () => {
    expect(planRentalWebHold(rental({ status: "out_of_service" }), published, now)).toEqual({ action: "none" });
    expect(planRentalWebHold(rental({ status: "active" }), nothing, now)).toMatchObject({ action: "create" });
  });
});

describe("rentalWebHoldStatus", () => {
  it("muestra la orden, el error o el motivo", () => {
    expect(rentalWebHoldStatus({ webStatus: "synced", webError: null, wpOrderId: 3700 })).toEqual({
      tone: "ok",
      text: "Auto bloqueado en la web (orden #3700).",
    });
    expect(rentalWebHoldStatus({ webStatus: "failed", webError: "La unidad ya está ocupada", wpOrderId: null }).tone).toBe(
      "error",
    );
    expect(rentalWebHoldStatus({ webStatus: "synced", webError: "La reserva está cancelada.", wpOrderId: null })).toEqual({
      tone: "muted",
      text: "La reserva está cancelada.",
    });
  });
});

describe("webHoldVisibility", () => {
  const base = {
    origin: "manual",
    wpBookingId: null,
    status: "reserved",
    endAt: end,
    vehicle: { ownership: "own", wpCarId: 5 },
  };

  it("muestra el estado de las publicadas y ofrece publicar las viejas", () => {
    expect(webHoldVisibility(base, true, now)).toBe("status");
    expect(webHoldVisibility(base, false, now)).toBe("offer");
  });

  it("no aparece en reservas de la web, autos de terceros ni reservas terminadas sin publicar", () => {
    expect(webHoldVisibility({ ...base, origin: "vikrentcar", wpBookingId: 3500 }, false, now)).toBe("hidden");
    expect(webHoldVisibility({ ...base, vehicle: { ownership: "third_party", wpCarId: null } }, true, now)).toBe("hidden");
    expect(webHoldVisibility({ ...base, status: "finished" }, false, now)).toBe("hidden");
  });
});
