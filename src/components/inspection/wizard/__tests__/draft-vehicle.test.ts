import { describe, expect, it } from "vitest";
import { reconcileSavedVehicle, vehicleBoundReset } from "../draft-vehicle";
import type { Draft } from "../types";

describe("reconcileSavedVehicle", () => {
  it("mismo auto que la reserva → keep", () => {
    expect(reconcileSavedVehicle("tb", { vehicleId: "tb", vehicleBaseline: "tb" })).toEqual({ kind: "keep" });
  });

  it("la unidad de la reserva cambió por fuera del wizard → reassigned (caso #3435: borrador con CR QP, reserva en CR TB)", () => {
    expect(reconcileSavedVehicle("tb", { vehicleId: "qp", vehicleBaseline: "qp" })).toEqual({ kind: "reassigned" });
  });

  it("cambió por fuera aunque además hubo un cambio dentro del wizard → reassigned", () => {
    expect(reconcileSavedVehicle("tb", { vehicleId: "xj", vehicleBaseline: "qp" })).toEqual({ kind: "reassigned" });
  });

  it("cambio de unidad dentro del wizard y recarga → swapped (hay que revalidar)", () => {
    expect(reconcileSavedVehicle("tb", { vehicleId: "qp", vehicleBaseline: "tb" })).toEqual({
      kind: "swapped",
      vehicleId: "qp",
    });
  });

  it("reserva sin unidad: respeta la elegida del selector", () => {
    expect(reconcileSavedVehicle("", { vehicleId: "qp", vehicleBaseline: "" })).toEqual({ kind: "keep" });
  });

  it("reserva que estaba sin unidad y el sync le asignó una → reassigned", () => {
    expect(reconcileSavedVehicle("tb", { vehicleId: "qp", vehicleBaseline: "" })).toEqual({ kind: "reassigned" });
  });

  describe("borradores de antes de v160 (sin vehicleBaseline)", () => {
    it("auto distinto al de la reserva → manda la reserva", () => {
      expect(reconcileSavedVehicle("tb", { vehicleId: "qp" })).toEqual({ kind: "reassigned" });
    });
    it("mismo auto → keep", () => {
      expect(reconcileSavedVehicle("tb", { vehicleId: "tb" })).toEqual({ kind: "keep" });
    });
    it("reserva todavía sin unidad → respeta la del selector", () => {
      expect(reconcileSavedVehicle("", { vehicleId: "qp" })).toEqual({ kind: "keep" });
    });
  });
});

describe("vehicleBoundReset", () => {
  it("toma la unidad y el km del borrador fresco y limpia lo atado al auto físico y la firma", () => {
    const fresh = { vehicleId: "tb", vehicleBaseline: "tb", km: "52000" } as Draft;
    expect(vehicleBoundReset(fresh)).toEqual({
      vehicleId: "tb",
      vehicleBaseline: "tb",
      km: "52000",
      kmConfirmed: false,
      fuelLevel: 0,
      checklist: {},
      damages: [],
      signatureKey: undefined,
      signaturePendingId: undefined,
      signatureUploadFailed: false,
    });
  });
});
