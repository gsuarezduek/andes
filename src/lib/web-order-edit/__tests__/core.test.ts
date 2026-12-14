import { describe, expect, it } from "vitest";
import { planWebOrderEdit, webEditStatus, type WebEditRental } from "../core";

const now = new Date("2027-03-01T12:00:00Z");
const start = new Date("2027-03-10T13:00:00Z");
const end = new Date("2027-03-13T13:00:00Z");

function rental(over: Partial<WebEditRental> = {}): WebEditRental {
  return {
    status: "reserved",
    wpBookingId: 3427,
    startAt: start,
    endAt: end,
    datesEditedAt: null,
    vehicleEditedAt: null,
    priceEditedAt: null,
    bookingStartAt: start,
    bookingEndAt: end,
    bookingWpCarId: 5,
    bookingCarIndex: 2,
    bookingTotal: 300000,
    contractTotal: null,
    vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 2 },
    ...over,
  };
}

describe("planWebOrderEdit", () => {
  it("igual que la web: nada", () => {
    expect(planWebOrderEdit(rental(), false, now)).toEqual({ action: "none" });
  });

  it("reserva manual (sin orden de la web): nada", () => {
    expect(planWebOrderEdit(rental({ wpBookingId: null, datesEditedAt: now, endAt: new Date("2027-03-14T13:00:00Z") }), false, now)).toEqual({
      action: "none",
    });
  });

  it("fechas cambiadas en Andes: manda las nuevas con el auto de la web", () => {
    const newEnd = new Date("2027-03-15T13:00:00Z");
    expect(planWebOrderEdit(rental({ datesEditedAt: now, endAt: newEnd }), false, now)).toEqual({
      action: "update",
      startAt: start,
      endAt: newEnd,
      idcar: 5,
      carindex: 2,
      total: null,
      changes: ["fechas"],
    });
  });

  it("auto elegido por un empleado: manda modelo y unidad", () => {
    const plan = planWebOrderEdit(
      rental({ vehicleEditedAt: now, vehicle: { ownership: "own", wpCarId: 7, wpCarIndex: 1 } }),
      false,
      now,
    );
    expect(plan).toMatchObject({ action: "update", idcar: 7, carindex: 1, startAt: start, endAt: end, changes: ["auto"] });
  });

  it("unidad asignada sola por Andes (sin vehicleEditedAt): no se escribe", () => {
    expect(
      planWebOrderEdit(rental({ vehicle: { ownership: "own", wpCarId: 5, wpCarIndex: 3 } }), false, now),
    ).toEqual({ action: "none" });
  });

  it("auto de un tercero o sin modelo en la web: no se manda el auto", () => {
    expect(
      planWebOrderEdit(rental({ vehicleEditedAt: now, vehicle: { ownership: "third_party", wpCarId: null, wpCarIndex: null } }), false, now),
    ).toEqual({ action: "none" });
  });

  it("con contrato distinto al total de la web, manda el total de Andes junto con el cambio", () => {
    const plan = planWebOrderEdit(
      rental({ datesEditedAt: now, endAt: new Date("2027-03-15T13:00:00Z"), contractTotal: 420000 }),
      false,
      now,
    );
    expect(plan).toMatchObject({ action: "update", total: 420000, changes: ["fechas", "total"] });
  });

  it("solo el total distinto, sin cambio de fechas ni auto: nada", () => {
    expect(planWebOrderEdit(rental({ contractTotal: 420000 }), false, now)).toEqual({ action: "none" });
  });

  it("precio editado en Andes (v229): manda el total solo, con las fechas y el auto de la web", () => {
    const plan = planWebOrderEdit(rental({ priceEditedAt: now, contractTotal: 420000 }), false, now);
    expect(plan).toEqual({
      action: "update",
      startAt: start,
      endAt: end,
      idcar: 5,
      carindex: 2,
      total: 420000,
      changes: ["total"],
    });
  });

  it("precio editado pero ya igual al de la web: nada", () => {
    expect(planWebOrderEdit(rental({ priceEditedAt: now, contractTotal: 300000 }), false, now)).toEqual({ action: "none" });
  });

  it("cancelada en Andes: cancela en la web solo si se pidió", () => {
    expect(planWebOrderEdit(rental({ status: "cancelled" }), true, now)).toEqual({ action: "cancel" });
    expect(planWebOrderEdit(rental({ status: "cancelled" }), false, now)).toEqual({ action: "none" });
  });

  it("finalizada, ya pasada o sin datos de la web: nada", () => {
    const edited = { datesEditedAt: now, endAt: new Date("2027-03-15T13:00:00Z") };
    expect(planWebOrderEdit(rental({ ...edited, status: "finished" }), false, now)).toEqual({ action: "none" });
    expect(planWebOrderEdit(rental({ ...edited, bookingStartAt: null }), false, now)).toEqual({ action: "none" });
    expect(
      planWebOrderEdit(rental({ ...edited, endAt: new Date("2027-02-20T13:00:00Z") }), false, now),
    ).toEqual({ action: "none" });
  });

  it("entregada con extensión: manda la devolución nueva", () => {
    const newEnd = new Date("2027-03-16T13:00:00Z");
    expect(planWebOrderEdit(rental({ status: "active", datesEditedAt: now, endAt: newEnd }), false, now)).toMatchObject({
      action: "update",
      endAt: newEnd,
    });
  });
});

describe("webEditStatus", () => {
  it("textos según el estado", () => {
    expect(webEditStatus({ webStatus: "failed", webError: "Sin unidades", cancelRequested: false })).toEqual({
      tone: "error",
      text: "No se pudo actualizar la orden de la web: Sin unidades",
    });
    expect(webEditStatus({ webStatus: "synced", webError: null, cancelRequested: true }).text).toBe(
      "Orden cancelada también en la web.",
    );
    expect(webEditStatus({ webStatus: "pending", webError: null, cancelRequested: false }).tone).toBe("pending");
  });
});
