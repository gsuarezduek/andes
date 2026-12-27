/**
 * Datos del contrato de MDZ Rent a Car (encabezado, condiciones económicas y
 * checklist canónico), tomados del contrato en papel vigente. Compartido entre
 * el seed, el wizard de entrega y el acta PDF.
 */

import type { Currency, TransferCurrency } from "@/lib/currency";

export const COMPANY = {
  name: "MDZ Rent a Car",
  legalName: "DUEK RENT SAS",
  cuit: "30-71823917-2",
  address: "Martin Zapata 355, Ciudad, Mendoza",
  phone: "+54 9 261 2306787",
  web: "www.mdzrentacar.com",
} as const;

/**
 * Condiciones económicas del contrato. Se registran para el acta, sin cobro
 * (los pagos están fuera de la v1). Todos los campos son opcionales.
 */
export type ContractPricing = {
  place?: string; // lugar de retiro/devolución
  dailyRate?: number; // $ por día (se precarga de VikRentCar: car_cost/days)
  days?: number; // cantidad de días (se precarga de VikRentCar: days)
  insuranceUpgrade?: boolean; // "Mejora de Seguro": baja la franquicia (destacado)
  // Franquicia/Garantía: un solo importe que es a la vez el deducible del
  // seguro (impreso en el acta) y la garantía tomada en la entrega (`deposit`,
  // que cubre daños en la liquidación de la devolución — nunca km/nafta).
  deductible?: number;
  kmPerDay?: number; // km incluidos por día
  extraKmRate?: number; // $ por km extra
  kmPacks?: number; // packs de KM adicionales contratados (0–20, 200 km c/u)
  kmPackPrice?: number; // $ por pack de KM
  unlimitedKm?: boolean; // "KM libres": sin límite, no se cobra excedente
  extraHourPercent?: number; // hora extra como % de la tarifa diaria
  kmIncluded?: number; // (compat) km para uso — reemplazado por kmPerDay
  extraHourRate?: number; // (compat) $ por hora extra — hoy derivado de extraHourPercent
  accessoriesDesc?: string;
  accessoriesAmount?: number;
  total?: number; // total a pagar
  sena?: number; // seña / entrega a cuenta
  paid?: number; // paga (lo abonado ahora)
  balance?: number; // saldo (total − seña − paga)
  deposit?: number; // garantía tomada en la entrega (= deductible); cubre daños en la devolución
  guaranteeForm?: string; // forma de la garantía (efectivo, tarjeta, etc.) — entrega
  // Medios de pago con los que se cobró "Paga" (entrega). `paid` es la suma de
  // `amount` (importe base) de estas líneas — dejó de tipearse a mano.
  payments?: RentalPayment[];
  // Saldo que la empresa decidió no cobrar (ver `RentalWriteOff`).
  writeOff?: RentalWriteOff;
  // Descuento acordado con el cliente (v248, `src/lib/agreed-discount.ts`):
  // `total` ya lo trae restado; esto es para mostrarlo y volver a editarlo.
  discount?: { amount: number; percent?: number; label?: string };
  // Horas de más por un retiro anticipado que se cobraron en la entrega
  // (v293): `total` ya las incluye; esto es para mostrarlas aparte.
  earlyPickupCharge?: number;
  // Reserva en dólares (v277, `src/lib/rental-currency.ts`): con "usd", todos
  // los importes de acá arriba (total, seña, paga, saldo, precio por día,
  // extras, descuento…) son US$. Sin dar = pesos. `usdRate` = dólar de precios
  // con el que se pasó a dólares (y el de respaldo para una línea sin valor
  // en dólares congelado). Las líneas de pago siguen en pesos (`amount`, lo
  // que va a Caja) y guardan aparte lo que valen en dólares (`usdValue`).
  currency?: Currency;
  usdRate?: number;
};

/**
 * Saldo de una reserva ya finalizada que un admin decidió "aceptar como
 * pérdida" (ej. un reclamo del cliente): deja de contar como pendiente — baja
 * el saldo de `computeRentalPayments` y la reserva sale de las alertas de
 * pago — pero queda registrado quién, cuándo y por qué. No genera ningún
 * movimiento de Caja (no entró ni salió plata). `amount` es acumulado.
 */
export type RentalWriteOff = {
  amount: number;
  reason: string;
  byName: string;
  at: string; // ISO
};

/**
 * Una línea de pago cargada en la entrega (medio de pago elegido + importe).
 * Snapshot al momento de cargarla: si el medio de pago cambia de nombre o %
 * después, esta línea no se ve afectada (la inspección es inmutable).
 *
 * `amount` (base) es lo que cuenta para "Paga"/Saldo — es la porción del
 * total que esta línea salda. `adjustedAmount` es lo que realmente entró
 * (con el recargo/descuento del medio ya aplicado) — es el importe real
 * cargado en Caja y el que se muestra en el acta por línea, para que las
 * cuentas cierren contra lo que efectivamente ingresó al banco. Un recargo
 * de tarjeta, por ejemplo, no reduce el saldo del cliente más de lo que
 * corresponde: si debía $50 y por pagar con tarjeta terminó abonando $53,
 * el saldo baja $50 (no $53) — el resto es el costo de la tarjeta, no parte
 * del alquiler.
 */
export type RentalPayment = {
  methodId?: string; // referencia informativa al PaymentMethod (puede haber sido borrado)
  methodName: string;
  adjustmentPercent?: number; // % al momento de cargar el pago (+ recargo, − descuento)
  amount: number; // importe base — es lo que suma a "Paga"
  adjustedAmount: number; // amount ajustado por el %; lo realmente cobrado (Caja, acta)
  // Aclaración libre, obligatoria cuando el medio elegido tenía `requiresNote`
  // (ej. "Otro"): indica a dónde fue el pago.
  note?: string;
  // Id del CashMovement que YA representa esta línea en Caja (creado por
  // "Agregar pago" o por el import automático de VikRentCar). Presente ⇒
  // saveHandover/saveReturn NO deben volver a crear un movimiento para esta
  // línea al guardar — evita contarla dos veces.
  cashMovementId?: string;
  // true = el medio de pago es un placeholder (no se pudo resolver a un medio
  // real de Andes) y todavía necesita que alguien lo confirme.
  unconfirmed?: boolean;
  // true = esta línea es una garantía/depósito (se devuelve, no es un cobro
  // real del alquiler): no suma a "Paga"/Saldo y en Caja se registra aparte,
  // en la pestaña Garantías, no en Movimientos (ver `paymentsToCashMovements`
  // en cash.ts y `paidTotal`/`guaranteeTotal` acá abajo).
  isGuarantee?: boolean;
  // Pago recibido en dólares: `usdAmount` = US$ base (antes del % del medio) y
  // `exchangeRate` = pesos por dólar pactados en el momento. `amount` y
  // `adjustedAmount` siguen siendo el equivalente en PESOS (usdAmount × rate,
  // con el % aplicado en el segundo), así saldo/"Paga"/acta no cambian. En Caja
  // el ingreso se registra en dólares (ver `paymentsToCashMovements`).
  usdAmount?: number;
  exchangeRate?: number;
  // Reserva en dólares (v277): lo que esta línea salda en US$, congelado al
  // cargarla. Un pago en dólares vale su `usdAmount`; uno en pesos, `amount`
  // ÷ el dólar de precios del día del pago (`usdValueRate`). Es lo que suma a
  // "Paga" en una reserva en dólares; en una en pesos no se usa.
  usdValue?: number;
  usdValueRate?: number;
  // Hay que emitirle una factura a este pago — `invoicingName`/`invoicingCuit`
  // se tipean al momento de cargarlo (no un catálogo). Se propaga tal cual al
  // CashMovement que genera (ver `paymentsToCashMovements` en cash.ts); el
  // registro de facturas (Caja → Facturación) queda aparte, sin vínculo
  // formal con esta línea.
  needsInvoice?: boolean;
  invoicingName?: string;
  invoicingCuit?: string;
  // Descuento opcional de la cuenta que el empleado eligió aplicar (ej. 10
  // por pagar el saldo en efectivo — `PaymentMethod.optionalDiscountPercent`).
  // Informativo: ya está incluido en `adjustmentPercent` (negativo), que es
  // lo que separa `amount` (cancela el saldo) de `adjustedAmount` (cobrado).
  discountPercent?: number;
  // El descuento se aplicó después de cargar el pago (v200): el empleado
  // cobró con descuento pero cargó el pago sin marcar la casilla. Guarda la
  // versión anterior de la línea para poder deshacerlo. `adjustedAmount` (lo
  // que entró a Caja) no cambia.
  discountAppliedLater?: {
    byName: string;
    at: string; // ISO
    previousAmount: number;
    previousAdjustmentPercent: number | null;
    /** Valor en dólares de antes, en una reserva en dólares (v279). */
    previousUsdValue?: number | null;
  };
};

/** Cómo se formatea/edita cada campo de pricing. */
export type PricingKind = "money" | "int" | "percent";

/** Campos de ContractPricing, con etiqueta y tipo, para formularios y acta. */
export const PRICING_FIELDS: { key: keyof ContractPricing; label: string; kind: PricingKind }[] = [
  { key: "dailyRate", label: "Precio por día", kind: "money" },
  { key: "days", label: "Cantidad de días", kind: "int" },
  { key: "kmPerDay", label: "Km por día", kind: "int" },
  { key: "extraKmRate", label: "Km extra ($ c/u)", kind: "money" },
  { key: "kmPacks", label: "Packs de KM (200 km c/u)", kind: "int" },
  { key: "extraHourPercent", label: "Hora extra (% de la tarifa)", kind: "percent" },
  { key: "accessoriesAmount", label: "Accesorios", kind: "money" },
  { key: "total", label: "Total a pagar", kind: "money" },
  { key: "sena", label: "Seña", kind: "money" },
  { key: "paid", label: "Paga", kind: "money" },
  { key: "balance", label: "Saldo", kind: "money" },
];

/** Etiqueta de un campo de `PRICING_FIELDS` en la moneda del contrato: en dólares (v278), «Km extra (c/u)» sin el «$». */
export function pricingFieldLabel(label: string, currency: Currency): string {
  return currency === "usd" ? label.replace("($ c/u)", "(c/u)") : label;
}

/** Km que suma cada pack de KM adicional. */
export const KM_PACK_SIZE = 200;
/** Cantidad máxima de packs de KM por alquiler. */
export const KM_PACK_MAX = 20;

/** Km adicionales comprados en packs (packs × 200). 0 si no hay packs cargados. */
export function kmPackKm(p: Pick<ContractPricing, "kmPacks">): number {
  return Math.max(0, Math.round(p.kmPacks ?? 0)) * KM_PACK_SIZE;
}

/**
 * Precio de referencia del pack de KM para un vehículo puntual: el de
 * camionetas si `isTruck`, si no el de autos (default). VikRentCar tiene dos
 * precios distintos en "Opciones del Vehículo" — este helper es la única
 * fuente de esa regla (precarga de la entrega y al reasignar el auto en el
 * wizard).
 */
export function kmPackPriceFor(
  isTruck: boolean,
  conditions: { kmPackPrice: number | null; kmPackPriceTruck: number | null },
): number | null {
  return (isTruck ? conditions.kmPackPriceTruck : conditions.kmPackPrice) ?? null;
}

/**
 * Franquicia (estándar y con mejora de seguro) para un vehículo puntual: la de
 * camionetas si `isTruck`, si no la de autos — la web de VikRentCar también
 * las separa. Una de camionetas sin cargar cae a la de autos (hasta que se
 * configure, se sigue mostrando la de siempre). Única fuente de la regla:
 * precarga de la entrega, cambio de unidad en el wizard, mensaje del
 * presupuesto y bot.
 */
export function deductiblesFor(
  isTruck: boolean,
  conditions: {
    deductible: number | null;
    deductibleReduced: number | null;
    deductibleTruck: number | null;
    deductibleReducedTruck: number | null;
  },
): { deductible: number | null; deductibleReduced: number | null } {
  if (!isTruck) return { deductible: conditions.deductible, deductibleReduced: conditions.deductibleReduced };
  return {
    deductible: conditions.deductibleTruck ?? conditions.deductible,
    deductibleReduced: conditions.deductibleReducedTruck ?? conditions.deductibleReduced,
  };
}

/** Columnas Decimal de franquicia de `ConditionSettings` → números para `deductiblesFor`. */
export function deductibleConditions(
  c: {
    deductible: { toString(): string } | null;
    deductibleReduced: { toString(): string } | null;
    deductibleTruck: { toString(): string } | null;
    deductibleReducedTruck: { toString(): string } | null;
  } | null,
): Parameters<typeof deductiblesFor>[1] {
  const n = (v: { toString(): string } | null | undefined) => (v != null ? Number(v) : null);
  return {
    deductible: n(c?.deductible),
    deductibleReduced: n(c?.deductibleReduced),
    deductibleTruck: n(c?.deductibleTruck),
    deductibleReducedTruck: n(c?.deductibleReducedTruck),
  };
}

/**
 * Importe final de una línea de pago tras aplicar el % del medio (+ recargo,
 * − descuento). Sin condición (`percent` null/undefined/0) devuelve el mismo
 * importe.
 */
export function paymentAdjustedAmount(amount: number, percent?: number | null): number {
  const v = amount * (1 + (percent ?? 0) / 100);
  return Number.isFinite(v) ? roundMoney(v) : amount;
}

/**
 * Importe total de los packs de KM (packs × precio del pack). `null` si no
 * hay packs cargados o falta el precio. El precio se precarga de
 * Configuración → Condiciones (autos o camionetas, ver `kmPackPriceFor`) pero
 * el empleado lo puede corregir a mano en el modal "Pack de KM" del wizard.
 */
export function kmPackAmount(p: Pick<ContractPricing, "kmPacks" | "kmPackPrice">): number | null {
  const packs = Math.max(0, Math.round(p.kmPacks ?? 0));
  if (packs <= 0 || p.kmPackPrice == null) return null;
  const v = packs * p.kmPackPrice;
  return Number.isFinite(v) ? roundMoney(v) : null;
}

/**
 * Importe de la hora extra derivado del % sobre la tarifa diaria.
 * `null` si falta la tarifa o el porcentaje.
 */
export function extraHourAmount(p: Pick<ContractPricing, "dailyRate" | "extraHourPercent">): number | null {
  if (p.dailyRate == null || p.extraHourPercent == null) return null;
  const v = (p.dailyRate * p.extraHourPercent) / 100;
  return Number.isFinite(v) ? roundMoney(v) : null;
}

/**
 * Saldo sugerido = total − seña − paga. `null` si no hay total cargado (sin
 * base no hay saldo que calcular). El empleado puede sobrescribirlo.
 */
export function computeBalance(
  p: Pick<ContractPricing, "total" | "sena" | "paid">,
): number | null {
  if (p.total == null || Number.isNaN(p.total)) return null;
  const v = p.total - (p.sena ?? 0) - (p.paid ?? 0);
  return Number.isFinite(v) ? roundMoney(v) : null;
}

/** Suma `amount` (o resta, si es negativo) a `pricing.total` y recalcula el saldo. */
export function addToContractTotal(pricing: ContractPricing, amount: number): ContractPricing {
  const nextTotal = roundMoney((pricing.total ?? 0) + amount);
  return {
    ...pricing,
    total: nextTotal,
    balance: computeBalance({ total: nextTotal, sena: pricing.sena, paid: pricing.paid }) ?? undefined,
  };
}

/** Redondea a centavos (2 decimales), evitando el ruido de punto flotante. */
export function roundMoney(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Importes de una línea de pago recibida en dólares: `amount`/`adjustedAmount`
 * en pesos (a la cotización pactada), `usdAdjusted` = US$ realmente cobrados
 * (con el % del medio) — es lo que se registra en Caja.
 */
export function usdPaymentAmounts(
  usdAmount: number,
  exchangeRate: number,
  percent?: number | null,
): { amount: number; adjustedAmount: number; usdAdjusted: number } {
  return {
    amount: roundMoney(usdAmount * exchangeRate),
    adjustedAmount: roundMoney(paymentAdjustedAmount(usdAmount, percent) * exchangeRate),
    usdAdjusted: paymentAdjustedAmount(usdAmount, percent),
  };
}

/** "US$ 500 × $ 1.500" para una línea en dólares; `null` si es en pesos. */
export function usdPaymentDetail(p: Pick<RentalPayment, "usdAmount" | "exchangeRate">): string | null {
  if (p.usdAmount == null || p.exchangeRate == null) return null;
  return `${formatMoney(p.usdAmount, "usd")} × ${formatMoney(p.exchangeRate, "ars")}`;
}

/**
 * Suma de `amount` de las líneas de pago que NO son garantía — es lo que
 * cuenta para "Paga"/Saldo (ver `RentalPayment.isGuarantee`). Una garantía
 * se devuelve, no paga el alquiler.
 */
export function paidTotal(payments: RentalPayment[]): number {
  return roundMoney(payments.filter((p) => !p.isGuarantee).reduce((a, p) => a + p.amount, 0));
}

/** Suma de `amount` de las líneas marcadas como garantía. */
export function guaranteeTotal(payments: RentalPayment[]): number {
  return roundMoney(payments.filter((p) => p.isGuarantee).reduce((a, p) => a + p.amount, 0));
}

/**
 * Une los pagos guardados en la reserva con los de un borrador del wizard.
 * Las líneas con `cashMovementId` ya están en Caja: manda la versión
 * guardada (el borrador del celular puede ser viejo, o haber quitado una
 * línea) y nunca se pierden — para anular una, se elimina el movimiento en
 * Caja. Del borrador solo se toman las líneas nuevas (sin `cashMovementId`).
 */
export function mergeLinkedPayments(saved: RentalPayment[], draft: RentalPayment[]): RentalPayment[] {
  return [...saved.filter((p) => p.cashMovementId), ...draft.filter((p) => !p.cashMovementId)];
}

/** true si las dos listas tienen las mismas líneas vinculadas a Caja. */
export function sameLinkedPayments(a: RentalPayment[], b: RentalPayment[]): boolean {
  const ids = (list: RentalPayment[]) =>
    list
      .map((p) => p.cashMovementId)
      .filter((id): id is string => !!id)
      .sort()
      .join(",");
  return ids(a) === ids(b);
}

/** Checklist de verificación del contrato (entrega). Configurable por el admin. */
export const CANONICAL_CHECKLIST = [
  "Lavado y aspirado",
  "Nivel de combustible: mismo nivel o superior",
  "Tablero sin testigos de alerta",
  "Arranque correcto",
  "Llave y cerradura en correcto funcionamiento",
  "Seguro vigente",
  "Tarjeta verde",
  "Documentación completa en guantera",
  "Kit de seguridad completo",
  "Gato y llave cruz en baúl",
  "Tuerca de seguridad",
  "Exterior filmado / fotografías tomadas",
  "Sin daños por granizo",
  "Vidrios en buen estado",
  "Ópticas delanteras y traseras OK",
  "Luces probadas (altas, bajas, giro, stop)",
  "Cubiertas en buen estado",
  "Espejos exteriores OK",
  "Plásticos interiores en buen estado",
  "Tapizados en buen estado",
  "Alfombras completas y limpias",
  "Levanta cristales funcionando",
  "Perfume / accesorios completos",
];

const arsFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatArs(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return arsFormatter.format(n);
}

// "es-AR" con moneda USD da "US$ …" (distinto del "$" de ARS) — es el
// formato que ya usa el dueño para distinguirlos a mano.
const usdFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatMoney(n: number | null | undefined, currency: Currency): string {
  if (n == null || Number.isNaN(n)) return "—";
  return currency === "usd" ? usdFormatter.format(n) : arsFormatter.format(n);
}

// BTC con hasta 8 decimales (satoshis) y el símbolo adelante, como "$" y
// "US$": "₿ 0,1".
const btcFormatter = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 8 });

export function formatBtc(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `₿ ${btcFormatter.format(n)}`;
}

/** Monto de un lado de un traspaso: pesos, dólares o BTC (cuentas Bitcoin). */
export function formatTransferAmount(n: number | null | undefined, currency: TransferCurrency): string {
  return currency === "btc" ? formatBtc(n) : formatMoney(n, currency);
}
