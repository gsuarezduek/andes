import { describe, expect, it } from "vitest";
import { resolveMovementDate } from "@/lib/cash-movement-date";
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
