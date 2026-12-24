import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import {
  computePickupSlotStatus,
  MAX_DELIVERIES_PER_SLOT,
  PICKUP_SLOT_MINUTES,
  pickupSlotOf,
  pickupSlotQueryWindow,
} from "@/lib/pickup-slots";

const at = (wall: string) => mendozaWallTimeToUtc(wall);

describe("pickupSlotOf", () => {
  it("mapea cada hora de Mendoza a su turno fijo HH:00 o HH:30", () => {
    expect(pickupSlotOf(at("2027-01-10T10:00"))).toEqual({ day: "2027-01-10", minute: 600 });
    expect(pickupSlotOf(at("2027-01-10T10:29"))).toEqual({ day: "2027-01-10", minute: 600 });
    expect(pickupSlotOf(at("2027-01-10T10:30"))).toEqual({ day: "2027-01-10", minute: 630 });
    expect(pickupSlotOf(at("2027-01-10T10:59"))).toEqual({ day: "2027-01-10", minute: 630 });
    // 00:10 de Mendoza son las 03:10 UTC: el día es el de Mendoza, no el de UTC.
    expect(pickupSlotOf(at("2027-01-10T00:10"))).toEqual({ day: "2027-01-10", minute: 0 });
    expect(pickupSlotOf(at("2027-01-10T23:45"))).toEqual({ day: "2027-01-10", minute: 1410 });
  });
});

describe("pickupSlotQueryWindow", () => {
  it("va del inicio del turno a la medianoche de Mendoza", () => {
    const { from, to } = pickupSlotQueryWindow(at("2027-01-10T10:15"));
    expect(from).toEqual(at("2027-01-10T10:00"));
    expect(to).toEqual(at("2027-01-11T00:00"));
  });
});

describe("computePickupSlotStatus", () => {
  it("usa un turno de 30 minutos y 2 entregas como tope", () => {
    expect(PICKUP_SLOT_MINUTES).toBe(30);
    expect(MAX_DELIVERIES_PER_SLOT).toBe(2);
  });

  it("sin entregas: libre", () => {
    expect(computePickupSlotStatus(at("2027-01-10T10:15"), [])).toEqual({
      requested_time: "10:15",
      slot: "10:00",
      deliveries_count: 0,
      max_deliveries: 2,
      is_full: false,
      next_available_slot: null,
    });
  });

  it("con 1 entrega en el turno: libre", () => {
    const status = computePickupSlotStatus(at("2027-01-10T10:00"), [at("2027-01-10T10:20")]);
    expect(status.deliveries_count).toBe(1);
    expect(status.is_full).toBe(false);
    expect(status.next_available_slot).toBeNull();
  });

  it("2 entregas en el mismo turno (10:00 y 10:15): lleno, propone las 10:30", () => {
    const status = computePickupSlotStatus(at("2027-01-10T10:00"), [at("2027-01-10T10:00"), at("2027-01-10T10:15")]);
    expect(status).toEqual({
      requested_time: "10:00",
      slot: "10:00",
      deliveries_count: 2,
      max_deliveries: 2,
      is_full: true,
      next_available_slot: "10:30",
    });
  });

  it("pedido a las 10:20 con el turno de las 10:00 lleno: el próximo es el de las 10:30, no las 10:50", () => {
    const status = computePickupSlotStatus(at("2027-01-10T10:20"), [at("2027-01-10T10:00"), at("2027-01-10T10:29")]);
    expect(status.slot).toBe("10:00");
    expect(status.is_full).toBe(true);
    expect(status.next_available_slot).toBe("10:30");
  });

  it("turnos seguidos llenos (10:00 y 10:30): propone las 11:00", () => {
    const deliveries = [at("2027-01-10T10:00"), at("2027-01-10T10:15"), at("2027-01-10T10:30"), at("2027-01-10T10:45")];
    const status = computePickupSlotStatus(at("2027-01-10T10:10"), deliveries);
    expect(status.is_full).toBe(true);
    expect(status.next_available_slot).toBe("11:00");
  });

  it("un turno con 1 entrega sigue sirviendo como próximo", () => {
    const deliveries = [at("2027-01-10T10:00"), at("2027-01-10T10:15"), at("2027-01-10T10:40")];
    expect(computePickupSlotStatus(at("2027-01-10T10:00"), deliveries).next_available_slot).toBe("10:30");
  });

  it("más de 2 entregas (cargadas igual por clientes que insistieron): sigue lleno", () => {
    const deliveries = [at("2027-01-10T10:00"), at("2027-01-10T10:05"), at("2027-01-10T10:10")];
    const status = computePickupSlotStatus(at("2027-01-10T10:00"), deliveries);
    expect(status.deliveries_count).toBe(3);
    expect(status.is_full).toBe(true);
  });

  it("las entregas de otro día a la misma hora no cuentan", () => {
    const status = computePickupSlotStatus(at("2027-01-10T10:00"), [at("2027-01-11T10:00"), at("2027-01-09T10:15")]);
    expect(status.deliveries_count).toBe(0);
    expect(status.is_full).toBe(false);
  });

  it("sin turnos libres hasta el final del día: next_available_slot null", () => {
    const deliveries = [at("2027-01-10T23:00"), at("2027-01-10T23:10"), at("2027-01-10T23:30"), at("2027-01-10T23:50")];
    const status = computePickupSlotStatus(at("2027-01-10T23:00"), deliveries);
    expect(status.is_full).toBe(true);
    expect(status.next_available_slot).toBeNull();
  });

  it("el turno de las 23:30 lleno no propone uno del día siguiente", () => {
    const status = computePickupSlotStatus(at("2027-01-10T23:40"), [at("2027-01-10T23:30"), at("2027-01-10T23:31")]);
    expect(status.slot).toBe("23:30");
    expect(status.next_available_slot).toBeNull();
  });

  it("no propone un turno que ya empezó", () => {
    const deliveries = [at("2027-01-10T10:00"), at("2027-01-10T10:15")];
    const now = at("2027-01-10T10:40");
    expect(computePickupSlotStatus(at("2027-01-10T10:00"), deliveries, { now }).next_available_slot).toBe("11:00");
  });

  it("acepta otro tope y otra duración de turno", () => {
    const deliveries = [at("2027-01-10T10:00"), at("2027-01-10T10:40")];
    const status = computePickupSlotStatus(at("2027-01-10T10:50"), deliveries, { maxDeliveries: 2, slotMinutes: 60 });
    expect(status.slot).toBe("10:00");
    expect(status.is_full).toBe(true);
    expect(status.next_available_slot).toBe("11:00");
  });
});
