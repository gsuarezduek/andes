/**
 * «Editar precio y extras» de una reserva ya creada (v229). Puro y sin
 * `server-only`: lo usan el formulario (cliente) y la acción (servidor).
 *
 * Decisiones del dueño: aplica a todas las reservas (manuales y de la web) y
 * también con el auto entregado. Lo editado va siempre a `Rental.pricing`, el
 * contrato de Andes: el sync nunca lo pisa, y todo lo que muestra el precio
 * (saldo, confirmación, Reportes, la entrega) ya prefiere `pricing` sobre los
 * `booking_*` de la orden. Así la reserva de la web sigue guardando en
 * `booking_*` lo que tiene la web, y v216 puede compararlo con el de Andes.
 *
 * El formulario se arma desde lo guardado sin perder nada: el alquiler, los
 * extras reconocidos en el catálogo de la web y «Traslado y otros» = lo que
 * falta para llegar al total guardado (traslado, cupón, ajustes). Abrirlo y
 * guardar sin tocar nada no cambia el total.
 */
import { roundMoney, computeBalance, type ContractPricing } from "@/lib/contract";
import { agreedDiscountLabel, readAgreedDiscount, type AgreedDiscount } from "@/lib/agreed-discount";
import { kmPackKind } from "@/lib/km-pack-web";
import { dayRentFor, isInsuranceUpgrade } from "@/lib/sync/optionals";
import { EXTRA_MAX_QTY, extraLineAmount, type ExtraChoice, type ResolvedExtras, type WebExtra } from "@/lib/rental-price";

/** Lo que tiene que leer de la reserva. Montos ya en número (no Decimal). */
export type PriceEditRental = {
  pricing: unknown;
  bookingTotal: number | null;
  bookingPricePerDay: number | null;
  bookingDays: number | null;
  bookingAccessories: string | null;
  bookingAccessoriesAmount: number | null;
  bookingInsuranceUpgrade: boolean;
  bookingKmPacks: number | null;
};

/** Precio guardado hoy: el contrato si tiene total, si no la reserva (`booking_*`). */
export type StoredPrice = {
  source: "contract" | "booking";
  total: number | null;
  /** Alquiler (precio por día × días), si se sabe. */
  rent: number | null;
  accessoriesDesc: string | null;
  insuranceUpgrade: boolean;
  kmPacks: number;
  /** Descuento acordado (v248), ya restado de `total`. */
  discount: AgreedDiscount | null;
};

export function storedRentalPrice(r: PriceEditRental): StoredPrice {
  const p = (r.pricing ?? {}) as ContractPricing;
  if (p.total != null) {
    const days = p.days ?? r.bookingDays;
    const daily = p.dailyRate ?? r.bookingPricePerDay;
    return {
      source: "contract",
      total: p.total,
      rent: daily != null && days != null ? roundMoney(daily * days) : null,
      accessoriesDesc: p.accessoriesDesc !== undefined ? p.accessoriesDesc || null : r.bookingAccessories,
      insuranceUpgrade: p.insuranceUpgrade ?? r.bookingInsuranceUpgrade,
      kmPacks: p.kmPacks ?? r.bookingKmPacks ?? 0,
      discount: readAgreedDiscount(p),
    };
  }
  return {
    source: "booking",
    total: r.bookingTotal,
    rent:
      r.bookingPricePerDay != null && r.bookingDays != null ? roundMoney(r.bookingPricePerDay * r.bookingDays) : null,
    accessoriesDesc: r.bookingAccessories,
    insuranceUpgrade: r.bookingInsuranceUpgrade,
    kmPacks: r.bookingKmPacks ?? 0,
    discount: readAgreedDiscount(r.pricing),
  };
}

const norm = (s: string) => s.trim().toLocaleLowerCase("es");

/**
 * Extras guardados → elección del checklist. Los accesorios se guardan como
 * texto («Silla de bebé ×2, GPS», mismo formato en la web y en el alta), la
 * mejora de seguro como flag y los packs de km como cantidad. Lo que no está
 * en el catálogo no se marca: su importe queda en «Traslado y otros».
 * `extras` = los que se ofrecen para el auto (`extrasForVehicle`).
 */
export function extraChoicesFromStored(
  stored: Pick<StoredPrice, "accessoriesDesc" | "insuranceUpgrade" | "kmPacks">,
  extras: WebExtra[],
): ExtraChoice[] {
  const choices = new Map<number, number>();
  const accessories = extras.filter((e) => !isInsuranceUpgrade(e.name) && !kmPackKind(e.name));
  for (const part of (stored.accessoriesDesc ?? "").split(",")) {
    const m = part.trim().match(/^(.*?)(?:\s*×\s*(\d+))?$/);
    const name = m?.[1] ? norm(m[1]) : "";
    if (!name) continue;
    const extra = accessories.find((e) => norm(e.name) === name);
    if (!extra || choices.has(extra.wpId)) continue;
    const qty = m?.[2] ? Number(m[2]) : 1;
    choices.set(extra.wpId, extra.hasMany ? Math.min(EXTRA_MAX_QTY, Math.max(1, qty)) : 1);
  }
  if (stored.insuranceUpgrade) {
    const ins = extras.find((e) => isInsuranceUpgrade(e.name));
    if (ins) choices.set(ins.wpId, 1);
  }
  if (stored.kmPacks > 0) {
    const pack = extras.find((e) => kmPackKind(e.name) != null);
    if (pack) choices.set(pack.wpId, pack.hasMany ? Math.min(EXTRA_MAX_QTY, stored.kmPacks) : 1);
  }
  return extras.filter((e) => choices.has(e.wpId)).map((e) => ({ wpId: e.wpId, qty: choices.get(e.wpId)! }));
}

/**
 * Suma de los extras elegidos (los que no están en `extras` no suman).
 * `dayRent` = un día de alquiler, para el permiso de cruce a Chile.
 */
export function extrasAmount(choices: ExtraChoice[], extras: WebExtra[], days: number, dayRent: number | null = null): number {
  const byId = new Map(extras.map((e) => [e.wpId, e]));
  return choices.reduce((sum, c) => {
    const e = byId.get(c.wpId);
    return e && c.qty > 0 ? sum + extraLineAmount(e, c.qty, days, dayRent) : sum;
  }, 0);
}

export type PriceEditInitial = {
  rent: number;
  /** Traslado, cupón y ajustes: lo que falta para llegar al total guardado (puede ser negativo). */
  other: number;
  choices: ExtraChoice[];
  /** Total guardado (null = la reserva no tenía precio). Ya con el descuento restado. */
  total: number | null;
  /** Descuento acordado guardado (v248), para abrir el campo. */
  discount: AgreedDiscount | null;
};

/** Valores con los que abre el formulario. `days` = días de la reserva hoy. */
export function initialPriceEdit(stored: StoredPrice, extras: WebExtra[], days: number): PriceEditInitial {
  const choices = extraChoicesFromStored(stored, extras);
  // Sin alquiler guardado, el permiso de Chile no suma: lo que falta queda en el alquiler.
  const extrasTotal = extrasAmount(choices, extras, days, dayRentFor(stored.rent, days));
  const discount = stored.discount;
  if (stored.total == null) return { rent: stored.rent ?? 0, other: 0, choices, total: null, discount };
  // El descuento se suma de vuelta: «Traslado y otros» es lo que falta para el total antes del descuento.
  const gross = stored.total + (discount?.amount ?? 0);
  const rent = stored.rent ?? Math.max(0, roundMoney(gross - extrasTotal));
  return { rent, other: roundMoney(gross - rent - extrasTotal), choices, total: stored.total, discount };
}

export function sameChoices(a: ExtraChoice[], b: ExtraChoice[]): boolean {
  const key = (l: ExtraChoice[]) =>
    l
      .filter((c) => c.qty > 0)
      .map((c) => `${c.wpId}:${c.qty}`)
      .sort()
      .join(",");
  return key(a) === key(b);
}

/** Importe con signo: «-5.000», «$ 1.234,50». Null si no se entiende. */
export function parseSignedAmount(raw: string, parse: (s: string) => number | null): number | null {
  const s = raw.trim();
  if (!s) return 0;
  const negative = s.startsWith("-") || s.startsWith("−");
  const n = parse(negative ? s.slice(1) : s);
  return n == null ? null : negative ? -n : n;
}

export type PriceEditInput = {
  rent: number;
  other: number;
  days: number;
  extras: ResolvedExtras;
  /** Descuento acordado (v248); null o sin dar = sin descuento (se saca el guardado). */
  discount?: AgreedDiscount | null;
  /** Cambió el alquiler o los días: se reescriben precio por día y días. */
  rentChanged: boolean;
  /** Cambiaron los extras (o su importe, por los días): se reescriben. */
  extrasChanged: boolean;
  /** Franquicias de Condiciones para el auto (`deductiblesFor`), para la mejora de seguro. */
  deductibles: { deductible: number; deductibleReduced: number } | null;
  /** Lo que la entrega volvería a precargar desde la reserva si el contrato no lo tiene. */
  booking: { accessoriesAmount: number | null; kmPacks: number | null };
};

/**
 * Contrato nuevo. Siempre escribe el total (y el saldo); el resto solo si
 * cambió, para no pisar lo que la entrega cargó a mano (precio del pack,
 * franquicia propia). Lo que se saca queda en 0/"" si la reserva lo tiene,
 * porque si no la entrega lo volvería a precargar desde `booking_*`.
 */
export function planContractPriceEdit(pricing: ContractPricing, input: PriceEditInput): ContractPricing {
  const total = roundMoney(input.rent + input.other + input.extras.total - (input.discount?.amount ?? 0));
  const next: ContractPricing = { ...pricing, total };
  if (input.discount) next.discount = input.discount;
  else delete next.discount;
  // El cargo por retiro anticipado (v293) viaja dentro de «Traslado y otros»:
  // si lo bajaron de ese importe, ya no se está cobrando.
  if (next.earlyPickupCharge != null && input.other < next.earlyPickupCharge) delete next.earlyPickupCharge;
  const balance = computeBalance({ total, sena: pricing.sena, paid: pricing.paid });
  if (balance != null) next.balance = balance;

  if (input.rentChanged) {
    next.days = input.days;
    next.dailyRate = roundMoney(input.rent / (input.days > 0 ? input.days : 1));
  }
  if (input.extrasChanged) {
    const e = input.extras;
    next.accessoriesDesc = e.accessoriesDesc ?? "";
    setOrClear(next, "accessoriesAmount", e.accessoriesAmount, input.booking.accessoriesAmount != null);
    setOrClear(next, "kmPacks", e.kmPacks, input.booking.kmPacks != null && input.booking.kmPacks > 0);
    if (e.kmPackPrice != null) next.kmPackPrice = e.kmPackPrice;
    const wasUpgraded = pricing.insuranceUpgrade ?? false;
    next.insuranceUpgrade = e.insuranceUpgrade;
    // Franquicia: solo si era la de Condiciones (una escrita a mano no se toca).
    const d = input.deductibles;
    if (d && pricing.deductible != null && wasUpgraded !== e.insuranceUpgrade) {
      const before = wasUpgraded ? d.deductibleReduced : d.deductible;
      if (pricing.deductible === before) next.deductible = e.insuranceUpgrade ? d.deductibleReduced : d.deductible;
    }
  }
  return next;
}

function setOrClear(
  p: ContractPricing,
  key: "accessoriesAmount" | "kmPacks",
  value: number | null,
  bookingHasIt: boolean,
): void {
  if (value != null && value > 0) p[key] = value;
  else if (bookingHasIt) p[key] = 0;
  else delete p[key];
}

/**
 * Corrección del total de una reserva finalizada (v295, solo admin): cambia el
 * total y el saldo, nada más (pagos, días, extras y liquidación quedan como
 * están). El descuento acordado se saca: ya no describe el total nuevo (mismo
 * criterio que la entrega, v248).
 */
export function planTotalCorrection(pricing: ContractPricing, newTotal: number): ContractPricing {
  const total = roundMoney(newTotal);
  const next: ContractPricing = { ...pricing, total };
  const balance = computeBalance({ total, sena: pricing.sena, paid: pricing.paid });
  if (balance != null) next.balance = balance;
  delete next.discount;
  return next;
}

/**
 * Contrato para el acta: sin las correcciones hechas después de la devolución
 * (`RentalPriceEdit.afterReturn`). El acta se puede volver a generar en
 * cualquier momento y no puede cambiar el total que firmó el cliente.
 */
export function pricingWithoutCorrections(
  pricing: ContractPricing,
  corrections: { previousTotal: number | null; newTotal: number }[],
): ContractPricing {
  if (pricing.total == null) return pricing;
  const delta = corrections.reduce((a, c) => a + c.newTotal - (c.previousTotal ?? c.newTotal), 0);
  if (Math.abs(delta) < 0.01) return pricing;
  return {
    ...pricing,
    total: roundMoney(pricing.total - delta),
    ...(pricing.balance != null ? { balance: roundMoney(pricing.balance - delta) } : {}),
  };
}

/** Resumen para el historial: «Alquiler $ X → $ Y · Extras: A, B → C». */
export function priceEditSummary(input: {
  rentBefore: number;
  rentAfter: number;
  extrasBefore: string[];
  extrasAfter: string[];
  otherBefore: number;
  otherAfter: number;
  discountBefore?: AgreedDiscount | null;
  discountAfter?: AgreedDiscount | null;
  format: (n: number) => string;
}): string {
  const parts: string[] = [];
  const f = input.format;
  if (Math.abs(input.rentBefore - input.rentAfter) >= 0.01) parts.push(`Alquiler ${f(input.rentBefore)} → ${f(input.rentAfter)}`);
  const before = input.extrasBefore.join(", ") || "ninguno";
  const after = input.extrasAfter.join(", ") || "ninguno";
  if (before !== after) parts.push(`Extras: ${before} → ${after}`);
  if (Math.abs(input.otherBefore - input.otherAfter) >= 0.01)
    parts.push(`Traslado y otros ${f(input.otherBefore)} → ${f(input.otherAfter)}`);
  const db = input.discountBefore?.amount ?? 0;
  const da = input.discountAfter?.amount ?? 0;
  if (Math.abs(db - da) >= 0.01) {
    const show = (d: AgreedDiscount | null | undefined) => (d ? `${agreedDiscountLabel(d)} ${f(d.amount)}` : "sin descuento");
    parts.push(`${show(input.discountBefore)} → ${show(input.discountAfter)}`);
  }
  return parts.join(" · ") || "Sin cambios de detalle";
}

/** «Silla de bebé ×2» / «Mejora de seguro»: nombres de los extras elegidos. */
export function choiceLabels(choices: ExtraChoice[], extras: WebExtra[]): string[] {
  const byId = new Map(extras.map((e) => [e.wpId, e]));
  return choices.flatMap((c) => {
    const e = byId.get(c.wpId);
    if (!e || c.qty <= 0) return [];
    return [c.qty > 1 ? `${e.name} ×${c.qty}` : e.name];
  });
}
