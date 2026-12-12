import { describe, expect, it } from "vitest";
import { resolveMovementDate, resolveMovementRedate } from "@/lib/cash-movement-date";
import { formatDateTimeInput } from "@/lib/datetime";

// 08/12/2026 10:30 en Mendoza (UTC-3).
const now = new Date("2026-12-08T13:30:00Z");

describe("resolveMovementDate", () => {
  it("vacío u hoy → ahora, sin marcar como cargado con otra fecha", () => {
    expect(resolveMovementDate("", now)).toEqual({ ok: true, createdAt: now, backdated: false });
    expect(resolveMovementDate(undefined, now)).toEqual({ ok: true, createdAt: now, backdated: false });
    expect(resolveMovementDate("2026-12-08", now)).toEqual({ ok: true, createdAt: now, backdated: false });
  });

  it("un día anterior → ese día a la misma hora de Mendoza", () => {
    const r = resolveMovementDate("2026-12-05", now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.backdated).toBe(true);
    expect(formatDateTimeInput(r.createdAt)).toBe("2026-12-05T10:30");
  });

  it("de noche en Mendoza no corre el día (ya es mañana en UTC)", () => {
    const lateNight = new Date("2026-12-09T02:30:00Z"); // 08/12 23:30 en Mendoza
    expect(resolveMovementDate("2026-12-08", lateNight).ok && resolveMovementDate("2026-12-08", lateNight)).toMatchObject({
      backdated: false,
    });
    const r = resolveMovementDate("2026-12-07", lateNight);
    expect(r.ok && formatDateTimeInput(r.createdAt)).toBe("2026-12-07T23:30");
  });

  it("rechaza fechas futuras, inválidas o de hace más de un año", () => {
    expect(resolveMovementDate("2026-12-09", now)).toMatchObject({ ok: false });
    expect(resolveMovementDate("2026-02-31x", now)).toMatchObject({ ok: false });
    expect(resolveMovementDate("2025-12-01", now)).toMatchObject({ ok: false });
    expect(resolveMovementDate("2025-12-08", now)).toMatchObject({ ok: true });
  });
});

describe("resolveMovementRedate (v190)", () => {
  // Cargado el 06/12 a las 22:15 de Mendoza (ya 07/12 en UTC).
  const current = new Date("2026-12-07T01:15:00Z");

  it("mueve el movimiento a otro día conservando su hora de Mendoza", () => {
    const r = resolveMovementRedate("2026-12-02", current, now);
    expect(r.ok && r.changed).toBe(true);
    if (!r.ok) return;
    expect(formatDateTimeInput(r.createdAt)).toBe("2026-12-02T22:15");
  });

  it("el mismo día que ya tenía no es un cambio", () => {
    expect(resolveMovementRedate("2026-12-06", current, now)).toEqual({ ok: true, createdAt: current, changed: false });
  });

  it("hoy, con una hora que todavía no llegó, queda ahora", () => {
    const r = resolveMovementRedate("2026-12-08", current, now);
    expect(r).toEqual({ ok: true, createdAt: now, changed: true });
  });

  it("rechaza fechas futuras, inválidas o de hace más de un año", () => {
    expect(resolveMovementRedate("2026-12-09", current, now).ok).toBe(false);
    expect(resolveMovementRedate("2026-13-01", current, now).ok).toBe(false);
    expect(resolveMovementRedate("2025-12-01", current, now).ok).toBe(false);
  });
});
