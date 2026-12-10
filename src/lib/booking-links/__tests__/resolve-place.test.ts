import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { resolvePlace } from "@/lib/booking-links/create";

const places = [
  { id: 4, name: "Oficina", ordering: 1 },
  { id: 5, name: "Aeropuerto (Auto)", ordering: 2 },
  { id: 8, name: "Aeropuerto (Camioneta)", ordering: 3 },
  { id: 9, name: "Hotel (Auto)", ordering: 4 },
  { id: 7, name: "Otro", ordering: 5 },
];

describe("resolvePlace", () => {
  it("sin lugar va a la oficina", () => {
    expect(resolvePlace(places, "", false)).toMatchObject({ ok: true, place: { id: 4 } });
    expect(resolvePlace(places, undefined, true)).toMatchObject({ ok: true, place: { id: 4 } });
  });

  it("aeropuerto elige la variante del tipo de vehículo", () => {
    expect(resolvePlace(places, "aeropuerto", false)).toMatchObject({ ok: true, place: { id: 5 } });
    expect(resolvePlace(places, "Aeropuerto", true)).toMatchObject({ ok: true, place: { id: 8 } });
  });

  it("acepta mayúsculas y acentos distintos", () => {
    expect(resolvePlace(places, "OFICINA", false)).toMatchObject({ ok: true, place: { id: 4 } });
  });

  it("«Otro» no se reserva por link", () => {
    expect(resolvePlace(places, "otro", false).ok).toBe(false);
  });

  it("una dirección cualquiera es «Otro»: se deriva", () => {
    const r = resolvePlace(places, "Av. San Martín 1200", false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("cotiza aparte");
  });

  it("si el auto no ofrece «Otro», devuelve los lugares disponibles", () => {
    const r = resolvePlace(places.filter((p) => p.id !== 7), "Bariloche", false);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Oficina");
  });
});
