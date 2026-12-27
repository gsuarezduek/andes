import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc as at } from "@/lib/datetime";
import { draftPeriod, pickupCardVisible, pickupIssue, pickupPayload, refreshPickup, withPickup } from "../pickup";
import type { Draft } from "../types";

const ctx = { startAt: at("2026-12-27T14:00"), endAt: at("2026-12-30T14:00") };
const now = at("2026-12-27T12:05");

const draft = (extra: Partial<Draft> = {}): Draft =>
  ({
    pickedUpAt: "2026-12-27T12:00",
    pickupChoice: "",
    pickupChosenAt: 0,
    pickupReturn: "keep",
    pickupCharge: "",
    pickupChargeApplied: 0,
    pricing: { total: "300000", paid: "100000", balance: "200000", days: "3", dailyRate: "100000", extraHourPercent: "20" },
    ...extra,
  }) as unknown as Draft;

describe("hora real de salida en el wizard (v293)", () => {
  it("sin diferencia no aparece ni manda nada; con diferencia pide confirmar", () => {
    const onTime = draft({ pickedUpAt: "2026-12-27T14:20" });
    expect(pickupCardVisible(onTime, ctx)).toBe(false);
    expect(pickupIssue(onTime, ctx, now)).toBeUndefined();
    expect(pickupPayload(onTime, ctx)).toBeUndefined();
    expect(pickupIssue(draft(), ctx, now)?.field).toBe("pickup");
    expect(pickupCardVisible(draft(), undefined)).toBe(false);
  });

  it("dejar la pactada no manda nada y sigue de largo", () => {
    const d = withPickup(draft(), { pickupChoice: "agreed" }, ctx);
    expect(pickupIssue(d, ctx, now)).toBeUndefined();
    expect(pickupPayload(d, ctx)).toBeUndefined();
    expect(draftPeriod(d, ctx)).toEqual(ctx);
  });

  it("la real queda sin cargo por defecto, con la devolución pactada", () => {
    const d = withPickup(draft(), { pickupChoice: "real" }, ctx);
    expect(d.pricing.total).toBe("300000");
    expect(pickupPayload(d, ctx)).toEqual({ at: "2026-12-27T12:00", returnMode: "keep" });
    expect(draftPeriod(d, ctx).endAt).toEqual(ctx.endAt);
  });

  it("cobrar suma al total y al saldo una sola vez, y cambiar de idea lo saca", () => {
    let d = withPickup(draft(), { pickupChoice: "real" }, ctx);
    d = withPickup(d, { pickupReturn: "charge" }, ctx);
    expect(d.pricing).toMatchObject({ total: "340000", balance: "240000" });
    d = withPickup(d, {}, ctx);
    expect(d.pricing.total).toBe("340000");
    d = withPickup(d, { pickupCharge: "25000" }, ctx);
    expect(d.pricing.total).toBe("325000");
    expect(pickupPayload(d, ctx)).toEqual({ at: "2026-12-27T12:00", returnMode: "charge", charge: 25_000 });
    d = withPickup(d, { pickupReturn: "shift" }, ctx);
    expect(d.pricing).toMatchObject({ total: "300000", balance: "200000" });
    expect(draftPeriod(d, ctx).endAt).toEqual(at("2026-12-30T12:00"));
    d = withPickup(withPickup(d, { pickupReturn: "charge" }, ctx), { pickupChoice: "agreed" }, ctx);
    expect(d.pricing.total).toBe("300000");
  });

  it("si las horas entran en los días contratados no cobra ni mueve nada, aunque quede elegido", () => {
    const covered = draft({ pickupChoice: "real", pickupReturn: "charge", pickupCharge: "25000" });
    covered.pricing = { ...covered.pricing, days: "4" };
    const d = withPickup(covered, {}, ctx);
    expect(d.pickupChargeApplied).toBe(0);
    expect(pickupPayload(d, ctx)).toEqual({ at: "2026-12-27T12:00", returnMode: "keep" });
  });

  it("cobrar sin importe frena; sin total no suma nada", () => {
    const noRate = draft({ pickupChoice: "real", pickupReturn: "charge" });
    noRate.pricing = { total: "300000" };
    expect(pickupIssue(withPickup(noRate, {}, ctx), ctx, now)?.field).toBe("pickupCharge");
    const noTotal = draft({ pickupChoice: "real", pickupReturn: "charge" });
    noTotal.pricing = { ...noTotal.pricing, total: "" };
    expect(withPickup(noTotal, {}, ctx).pricing.total).toBe("");
  });

  it("al reabrir: una elección vieja se vuelve a preguntar (y saca el cargo); una reciente o firmada queda", () => {
    const ms = now.getTime();
    const charged = withPickup(draft(), { pickupChoice: "real", pickupReturn: "charge", pickupChosenAt: ms }, ctx);
    expect(refreshPickup(charged, "2026-12-27T13:00", ms + 60_000, ctx)).toBe(charged);
    const stale = refreshPickup(charged, "2026-12-27T17:00", ms + 5 * 3_600_000, ctx);
    expect(stale).toMatchObject({ pickupChoice: "", pickedUpAt: "2026-12-27T17:00", pickupChargeApplied: 0 });
    expect(stale.pricing.total).toBe("300000");
    const signed = { ...charged, signatureKey: "k" };
    expect(refreshPickup(signed, "2026-12-27T17:00", ms + 5 * 3_600_000, ctx)).toBe(signed);
  });
});
