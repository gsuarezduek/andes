/**
 * Opcionales de VikRentCar (`wp_vikrentcar_optionals`) → condiciones de Andes.
 *
 * La orden guarda los elegidos como `"id:cantidad;"` (ej. `"4:1;5:1;"`). Los
 * clasificamos contra el catálogo:
 *   - **Mejora de Seguro** (nombre con "seguro") → *flag* que baja la franquicia.
 *   - **Packs de km** ("200km autos/camionetas", v209) → cantidad + precio por
 *     pack, aparte: la entrega los pasa a `pricing.kmPacks`.
 *   - **Resto** (silla de bebé, etc.) → *accesorios*: descripción + importe.
 *
 * El importe contempla `perday × días` y la cantidad; el permiso de cruce a
 * Chile vale un día de alquiler (`isDayRentOptional`). Es una **precarga** que el
 * empleado ajusta; el sync nunca pisa `pricing`. Lógica pura (sin I/O) para testear.
 * Ver docs/wordpress-mapping.md.
 */

import type { RawOptional } from "./types";
import { kmPackKind } from "@/lib/km-pack-web";

export type ResolvedOptionals = {
  /** La reserva incluye "Mejora de Seguro" (franquicia reducida). */
  insuranceUpgrade: boolean;
  /** Descripción de los accesorios (packs de km, etc.), o null. */
  accessoriesDesc: string | null;
  /** Importe sumado de los accesorios (perday × días × cantidad), o null. */
  accessoriesAmount: number | null;
  /** Packs de km comprados, o null si no hay. */
  kmPacks: number | null;
  /** Lo cobrado por pack (importe de los packs ÷ cantidad), o null. */
  kmPackPrice: number | null;
};

/** Packs de km acumulados → cantidad y precio por pack (null si no hay). */
export function kmPackTotals(packs: number, amount: number): { kmPacks: number | null; kmPackPrice: number | null } {
  if (packs <= 0) return { kmPacks: null, kmPackPrice: null };
  return { kmPacks: packs, kmPackPrice: Math.round((amount / packs) * 100) / 100 };
}

/** Parsea `"id:cantidad;id:cantidad;"` → `[{ id, qty }]`. Cantidad ausente = 1. */
export function parseOptionals(raw: string | null | undefined): { id: number; qty: number }[] {
  if (!raw) return [];
  const out: { id: number; qty: number }[] = [];
  for (const part of raw.split(";")) {
    const t = part.trim();
    if (!t) continue;
    const [idS, qtyS] = t.split(":");
    const id = Number(idS);
    const qty = qtyS != null && qtyS !== "" ? Number(qtyS) : 1;
    if (Number.isFinite(id) && id > 0) {
      out.push({ id, qty: Number.isFinite(qty) && qty > 0 ? qty : 1 });
    }
  }
  return out;
}

/** ¿El opcional es una mejora de seguro? Se identifica por el nombre. */
export function isInsuranceUpgrade(name: string): boolean {
  return /seguro/i.test(name);
}

/**
 * ¿El opcional es el permiso de cruce a Chile? Cuesta **un día de alquiler**:
 * en VikRentCar figura con costo 1 y la web de MDZ lo reemplaza al cotizar por
 * el alquiler ÷ días (parche `MDZ-CHILE`, `mdz_chile_opt`). Se identifica por
 * el nombre (v247).
 */
export function isDayRentOptional(name: string): boolean {
  return /chile/i.test(name);
}

/** Valor de un día de alquiler (alquiler ÷ días), o null si no hay alquiler. */
export function dayRentFor(rent: number | null | undefined, days: number | null | undefined): number | null {
  return rent != null && rent > 0 && days != null && days > 0 ? rent / days : null;
}

/**
 * Importe de un opcional: costo × días (si es por día) × cantidad. El permiso
 * de cruce a Chile, un día de alquiler × cantidad (0 si no hay alquiler).
 */
export function optionalLineAmount(
  opt: { name: string; cost: number | null; perDay: boolean },
  qty: number,
  days: number | null,
  dayRent: number | null,
): number {
  if (isDayRentOptional(opt.name)) return Math.round((dayRent ?? 0) * qty);
  const d = days && days > 0 ? days : 1;
  return Math.round((opt.cost ?? 0) * (opt.perDay ? d : 1) * qty);
}

/**
 * Clasifica los opcionales de una reserva. `catalog` es `wp_vikrentcar_optionals`;
 * `days` los días del alquiler (para los opcionales por-día) y `carCost` el
 * alquiler de la orden (para el permiso de Chile). Los ids sin match en el
 * catálogo se ignoran.
 */
export function resolveOptionals(
  raw: string | null | undefined,
  catalog: RawOptional[],
  days: number | null,
  carCost: number | null = null,
): ResolvedOptionals {
  const parsed = parseOptionals(raw);
  if (parsed.length === 0) {
    return { insuranceUpgrade: false, accessoriesDesc: null, accessoriesAmount: null, kmPacks: null, kmPackPrice: null };
  }
  const byId = new Map(catalog.map((o) => [o.id, o]));
  const dayRent = dayRentFor(carCost, days);

  let insuranceUpgrade = false;
  const descParts: string[] = [];
  let amount = 0;
  let anyAccessory = false;
  let packs = 0;
  let packsAmount = 0;

  for (const { id, qty } of parsed) {
    const opt = byId.get(id);
    if (!opt) continue;
    if (isInsuranceUpgrade(opt.name)) {
      insuranceUpgrade = true;
      continue;
    }
    const line = optionalLineAmount(opt, qty, days, dayRent);
    if (kmPackKind(opt.name)) {
      packs += qty;
      if (Number.isFinite(line)) packsAmount += line;
      continue;
    }
    anyAccessory = true;
    descParts.push(qty > 1 ? `${opt.name} ×${qty}` : opt.name);
    if (Number.isFinite(line)) amount += line;
  }

  return {
    insuranceUpgrade,
    accessoriesDesc: descParts.length > 0 ? descParts.join(", ") : null,
    accessoriesAmount: anyAccessory ? Math.round(amount) : null,
    ...kmPackTotals(packs, packsAmount),
  };
}
