/**
 * Descuento acordado con el cliente (v248), en el presupuesto del Calendario
 * y en la reserva. Puro y sin `server-only`: lo usan los formularios
 * (cliente), las acciones y el comprobante.
 *
 * - Un descuento es un % o un monto fijo en pesos, sobre todo lo que paga el
 *   cliente (alquiler, traslado y extras), después del alquiler largo.
 * - En la reserva queda en `pricing.discount` y el total guardado ya lo trae
 *   restado: saldo, comprobante, Reportes y la entrega leen el total de
 *   siempre. `discount` es para mostrarlo (comprobante, ficha) y para que
 *   «Editar precio» lo vuelva a abrir.
 */
import { formatArs, roundMoney } from "@/lib/contract";

export type DiscountMode = "percent" | "amount";

/** Lo que guarda la reserva (`ContractPricing.discount`). */
export type AgreedDiscount = {
  /** Lo que se restó, en pesos (siempre > 0). */
  amount: number;
  /** % elegido, si fue un porcentaje (informativo: `amount` es lo que cuenta). */
  percent?: number;
  /** A qué responde: «Transferencia o Cripto», «Efectivo»… (vacío = a mano). */
  label?: string;
};

/** Lo que tipea el empleado: modo y valor (el valor ya parseado). */
export type DiscountInput = { mode: DiscountMode; value: number; label?: string | null };

/** Pesos que descuenta `input` sobre `subtotal`. Nunca más que el subtotal ni negativo. */
export function discountAmountFor(subtotal: number, input: DiscountInput | null | undefined): number {
  if (!input || !Number.isFinite(input.value) || input.value <= 0 || !Number.isFinite(subtotal) || subtotal <= 0) return 0;
  const raw = input.mode === "percent" ? (subtotal * Math.min(input.value, 100)) / 100 : input.value;
  return roundMoney(Math.min(subtotal, raw));
}

/** Descuento para guardar en la reserva, o null si no descuenta nada. */
export function agreedDiscountFor(subtotal: number, input: DiscountInput | null | undefined): AgreedDiscount | null {
  const amount = discountAmountFor(subtotal, input);
  if (amount <= 0 || !input) return null;
  const label = input.label?.trim();
  return {
    amount,
    ...(input.mode === "percent" ? { percent: input.value } : {}),
    ...(label ? { label } : {}),
  };
}

/** Descuento guardado → lo que abre el formulario (al revés que `agreedDiscountFor`). */
export function discountInputFrom(d: AgreedDiscount | null | undefined): DiscountInput | null {
  if (!d || !(d.amount > 0)) return null;
  return d.percent != null && d.percent > 0
    ? { mode: "percent", value: d.percent, label: d.label ?? null }
    : { mode: "amount", value: d.amount, label: d.label ?? null };
}

/** Lee `pricing.discount` de un JSON cualquiera (lo guardado puede venir de cualquier versión). */
export function readAgreedDiscount(pricing: unknown): AgreedDiscount | null {
  const d = (pricing as { discount?: unknown } | null)?.discount as Partial<AgreedDiscount> | undefined;
  if (!d || typeof d.amount !== "number" || !(d.amount > 0)) return null;
  return {
    amount: d.amount,
    ...(typeof d.percent === "number" && d.percent > 0 ? { percent: d.percent } : {}),
    ...(typeof d.label === "string" && d.label.trim() ? { label: d.label.trim() } : {}),
  };
}

/** «−5 %», «−$ 20.000». */
export function discountValueLabel(input: Pick<DiscountInput, "mode" | "value">): string {
  return input.mode === "percent" ? `−${input.value.toLocaleString("es-AR")} %` : `−${formatArs(input.value)}`;
}

/** «Descuento (Transferencia o Cripto, −5 %)», «Descuento (−$ 20.000)», para la ficha y el historial. */
export function agreedDiscountLabel(d: AgreedDiscount): string {
  const value = d.percent != null ? `−${d.percent.toLocaleString("es-AR")} %` : null;
  const inner = [d.label, value].filter(Boolean).join(", ");
  return inner ? `Descuento (${inner})` : "Descuento";
}

/**
 * Valor tipeado → número: «5», «5,5», «20.000». null = vacío; NaN = no se
 * entiende. `parse` = `parseAmount` (se pasa para no atar este módulo a él).
 */
export function parseDiscountValue(raw: string, parse: (s: string) => number | null): number | null {
  const s = raw.trim().replace(/%/g, "").replace(/^[-−]/, "");
  if (!s) return null;
  return parse(s) ?? Number.NaN;
}

/** Valor del formulario inválido: NaN, negativo o un % de más de 100. */
export function invalidDiscount(mode: DiscountMode, value: number | null): boolean {
  if (value == null) return false;
  return !Number.isFinite(value) || value < 0 || (mode === "percent" && value > 100);
}

/**
 * Lo tipeado (modo + texto + atajo) → descuento, o `"invalid"`. null = sin
 * descuento. Lo usan el formulario (para mostrar) y el servidor (para guardar).
 */
export function discountInputFromRaw(
  mode: string,
  raw: string,
  label: string | null,
  parse: (s: string) => number | null,
): DiscountInput | null | "invalid" {
  const m: DiscountMode = mode === "amount" ? "amount" : "percent";
  const value = parseDiscountValue(raw, parse);
  if (invalidDiscount(m, value)) return "invalid";
  if (value == null || value <= 0) return null;
  return { mode: m, value, label: label?.trim() || null };
}

/** `discountMode`/`discountValue`/`discountLabel` de un formulario (ver `DiscountField`). */
export function discountInputFromForm(
  formData: FormData,
  parse: (s: string) => number | null,
): DiscountInput | null | "invalid" {
  return discountInputFromRaw(
    String(formData.get("discountMode") ?? ""),
    String(formData.get("discountValue") ?? ""),
    String(formData.get("discountLabel") ?? ""),
    parse,
  );
}

/** Columnas del presupuesto (`discountPercent`/`discountAmount`, Decimal) → descuento. */
export function quoteDiscountInput(percent: unknown, amount: unknown): DiscountInput | null {
  const p = percent != null ? Number(percent) : null;
  const a = amount != null ? Number(amount) : null;
  if (p != null && Number.isFinite(p) && p > 0) return { mode: "percent", value: p };
  if (a != null && Number.isFinite(a) && a > 0) return { mode: "amount", value: a };
  return null;
}

/**
 * Atajos del campo de descuento de la reserva: los descuentos por medio de
 * pago de la web (`gpayments`, hoy Transferencia/Cripto −5 %) y los opcionales
 * de Andes (Efectivo −10 %). Los medios con el mismo % van juntos.
 */
export function discountPresets(catalog: {
  adjustments: { name: string; value: number; unit: "percent" | "fixed" }[];
  cashDiscounts: { name: string; percent: number }[];
}): { label: string; percent: number }[] {
  const groups = new Map<number, string[]>();
  for (const a of catalog.adjustments) {
    if (a.unit !== "percent" || !Number.isFinite(a.value) || a.value >= 0) continue;
    const pct = -a.value;
    const names = groups.get(pct) ?? [];
    if (!names.includes(a.name)) names.push(a.name);
    groups.set(pct, names);
  }
  const web = [...groups.entries()].map(([percent, names]) => ({ label: joinNames(names), percent }));
  const cash = catalog.cashDiscounts
    .filter((d) => Number.isFinite(d.percent) && d.percent > 0 && d.percent < 100)
    .map((d) => ({ label: d.name, percent: d.percent }));
  return [...web, ...cash];
}

function joinNames(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} o ${names[names.length - 1]}`;
}

/** Mismo descuento (monto, % y a qué responde). */
export function sameDiscount(a: AgreedDiscount | null | undefined, b: AgreedDiscount | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return Math.abs(a.amount - b.amount) < 0.01 && (a.percent ?? null) === (b.percent ?? null) && (a.label ?? null) === (b.label ?? null);
}
