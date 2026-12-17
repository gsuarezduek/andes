/**
 * Liquidación de la devolución. Lógica pura (sin DB ni React) para testearla y
 * compartirla entre el wizard de devolución, la persistencia y el acta PDF.
 *
 * Cierra el círculo económico: a partir de la comparación entrega↔devolución y
 * de las condiciones del contrato (`Rental.pricing`), calcula el excedente de
 * km, la nafta faltante, el atraso de la devolución (ver src/lib/late-return)
 * y los cargos por daño nuevo. El excedente de km, la nafta y el atraso se
 * cobran siempre aparte (el cliente los abona directamente); la
 * garantía (depósito) **solo cubre daños nuevos** y se devuelve por el resto
 * — nunca se descuenta por km/nafta. **No procesa cobros** (pagos fuera de
 * alcance): sólo calcula y registra cómo se saldó.
 *
 * Convenciones: importes en ARS con hasta 2 decimales, km entero, nafta en
 * octavos (0–8).
 */
import { kmPackKm, type ContractPricing, type RentalPayment } from "@/lib/contract";
import { isLateReturn, lateReturnBreakdown, lateReturnCharge, type LateReturnBreakdown } from "@/lib/late-return";

export type SettlementMethod =
  | "efectivo"
  | "transferencia"
  | "retencion_deposito"
  | "none";

export type SettlementDamageCharge = { description: string; amount: number };

export type Settlement = {
  kmDriven: number;
  includedKm: number; // km incluidos por contrato (kmPerDay × days), 0 = sin límite
  extraKm: number;
  extraKmRate: number;
  extraKmCharge: number;
  fuelMissingEighths: number; // octavos de nafta faltantes (contexto; no se cobra solo)
  fuelCharge: number; // importe manual por nafta (default 0)
  // Devolución tardía (ver src/lib/late-return). Opcionales: las devoluciones
  // firmadas antes de que esto existiera no los tienen y se siguen
  // renderizando igual — mismo criterio que `method`/`note`.
  lateDays?: number; // días completos de atraso
  lateHours?: number; // horas del resto, al % de hora extra (0–4)
  lateCharge?: number; // importe por el atraso (editable por el empleado)
  damageCharges: SettlementDamageCharge[];
  damagesTotal: number;
  subtotal: number; // extraKmCharge + fuelCharge + lateCharge + damagesTotal
  deposit: number; // garantía tomada en la entrega
  depositApplied: number; // parte del depósito que cubre los daños
  // Lo que el cliente debe abonar aparte: km extra + nafta + devolución
  // tardía + daños que exceden el depósito. Puede coexistir con
  // depositReturn > 0.
  balanceDue: number;
  depositReturn: number; // depósito a devolver (lo no consumido por daños)
  // Pagos anotados para saldar (medio de pago real, igual sistema que la
  // entrega). Reemplaza a `method`/`note`, que quedan opcionales solo para
  // seguir renderizando devoluciones ya firmadas antes de este cambio.
  payments?: RentalPayment[];
  method?: SettlementMethod;
  note?: string;
};

export type SettlementInput = {
  handoverKm: number;
  returnKm: number;
  handoverFuel: number;
  returnFuel: number;
  pricing?: Pick<
    ContractPricing,
    | "kmPerDay"
    | "days"
    | "extraKmRate"
    | "deposit"
    | "unlimitedKm"
    | "kmPacks"
    | "dailyRate"
    | "extraHourPercent"
  > | null;
  /** Devolución pactada (`Rental.endAt`) y hora real en que volvió el auto
   *  — que no es cuándo se hace la recepción: el auto puede haber vuelto 2
   *  horas tarde y recibirse 4 horas tarde. Sin las dos no se cobra atraso. */
  endAt?: Date | null;
  returnedAt?: Date | null;
  newDamages?: { description?: string }[];
};

/** Atraso guardado en una liquidación. Ceros en las devoluciones firmadas
 *  antes de que el cargo por devolución tardía existiera. */
export function settlementLate(s: Pick<Settlement, "lateDays" | "lateHours">): LateReturnBreakdown {
  return { days: s.lateDays ?? 0, hours: s.lateHours ?? 0 };
}

/** True si hay línea de devolución tardía que mostrar. Un atraso sin importe
 *  igual se muestra (el empleado puede decidir no cobrarlo, y que figure es
 *  parte de lo que el cliente firma); un importe sin atraso también, para no
 *  esconder un cargo cargado a mano. */
export function hasLateReturnLine(
  s: Pick<Settlement, "lateDays" | "lateHours" | "lateCharge">,
): boolean {
  return isLateReturn(settlementLate(s)) || (s.lateCharge ?? 0) > 0;
}

/** Redondea a centavos (2 decimales), evitando el ruido de punto flotante. */
function round(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/**
 * Recalcula los totales (subtotal, depósito aplicado, saldo) a partir de las
 * líneas — que el empleado puede haber editado. Pura e idempotente.
 */
export function rollupSettlement(s: Settlement): Settlement {
  const damagesTotal = round(s.damageCharges.reduce((a, d) => a + (d.amount || 0), 0));
  const lateCharge = round(s.lateCharge || 0);
  const charges = (s.extraKmCharge || 0) + (s.fuelCharge || 0) + lateCharge;
  const subtotal = round(charges + damagesTotal);
  const deposit = s.deposit || 0;
  // La garantía solo cubre daños nuevos: km extra, nafta y el atraso se cobran
  // aparte y nunca se descuentan del depósito.
  const depositApplied = Math.min(damagesTotal, deposit);
  const balanceDue = round(charges + Math.max(0, damagesTotal - deposit));
  const depositReturn = Math.max(0, deposit - damagesTotal);
  return { ...s, lateCharge, damagesTotal, subtotal, depositApplied, balanceDue, depositReturn };
}

/**
 * Contrato con los días de las extensiones sumados (v245), para los km
 * incluidos y el control de km de la devolución: la extensión no
 * toca `pricing.days` (figura aparte en el acta), pero el cliente tuvo el auto
 * esos días. Cuentan también las que detectó el sync con el cargo pendiente.
 * Sin días pactados no cambia nada (no hay límite de km que agrandar).
 */
export function withExtensionDays<P extends Pick<ContractPricing, "days">>(
  pricing: P | null | undefined,
  extensions: { extraDays: number }[],
): P | null | undefined {
  const extra = extensions.reduce((a, e) => a + Math.max(0, e.extraDays), 0);
  if (!pricing || pricing.days == null || pricing.days <= 0 || extra <= 0) return pricing;
  return { ...pricing, days: pricing.days + extra };
}

/** Liquidación inicial autocalculada desde las condiciones de la entrega. */
export function computeSettlement(input: SettlementInput): Settlement {
  const kmDriven = Math.max(0, input.returnKm - input.handoverKm);
  const kmPerDay = input.pricing?.kmPerDay ?? 0;
  const days = input.pricing?.days ?? 0;
  // "KM libres": sin límite pactado → nunca hay excedente que cobrar. El km
  // incluido por contrato (día × tarifa) se suma con los packs de KM comprados.
  const includedKm = input.pricing?.unlimitedKm
    ? 0
    : (kmPerDay > 0 && days > 0 ? kmPerDay * days : 0) + kmPackKm(input.pricing ?? {});
  // Sin km incluido pactado no se cobra excedente (no hay límite).
  const extraKm = includedKm > 0 ? Math.max(0, kmDriven - includedKm) : 0;
  const extraKmRate = input.pricing?.extraKmRate ?? 0;
  const extraKmCharge = round(extraKm * extraKmRate);

  const fuelMissingEighths = Math.max(0, input.handoverFuel - input.returnFuel);

  // Atraso: solo si se sabe cuándo volvió el auto. El importe sugerido sale de
  // la tarifa diaria y del % de hora extra del contrato; sin tarifa queda en 0
  // para que lo cargue el empleado (igual que la nafta).
  const late =
    input.endAt && input.returnedAt
      ? lateReturnBreakdown(input.endAt, input.returnedAt)
      : { days: 0, hours: 0 };
  const lateCharge = lateReturnCharge(input.pricing, late) ?? 0;

  const damageCharges: SettlementDamageCharge[] = (input.newDamages ?? []).map((d, i) => ({
    description: d.description?.trim() || `Daño #${i + 1}`,
    amount: 0,
  }));

  return rollupSettlement({
    kmDriven,
    includedKm,
    extraKm,
    extraKmRate,
    extraKmCharge,
    fuelMissingEighths,
    fuelCharge: 0,
    lateDays: late.days,
    lateHours: late.hours,
    lateCharge,
    damageCharges,
    damagesTotal: 0,
    subtotal: 0,
    deposit: input.pricing?.deposit ?? 0,
    depositApplied: 0,
    balanceDue: 0,
    depositReturn: 0,
    payments: [],
  });
}
