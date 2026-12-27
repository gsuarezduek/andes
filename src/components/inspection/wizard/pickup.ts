/**
 * Hora real de salida en el wizard de entrega (v293). Puro: el paso «Datos»
 * solo dibuja lo que devuelve esto.
 */
import { computeBalance, roundMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { parseDecimal } from "@/lib/number-input";
import {
  earlyPickupCharge,
  parsePickupTime,
  pickupDiffers,
  pickupPeriod,
  pickupTimeIssue,
  type PickupInput,
  type PickupReturnMode,
} from "@/lib/pickup-time";
import type { StepIssue } from "./logic";
import type { Draft } from "./types";

export type PickupContext = { startAt: Date; endAt: Date };

/** Una elección más vieja que esto se vuelve a preguntar al reabrir el borrador. */
const CHOICE_TTL_MS = 2 * 60 * 60_000;

/** Se muestra si difiere de lo pactado, y sigue visible una vez que el empleado eligió. */
export function pickupCardVisible(draft: Draft, ctx: PickupContext | undefined): ctx is PickupContext {
  if (!ctx) return false;
  if (draft.pickupChoice) return true;
  const at = parsePickupTime(draft.pickedUpAt);
  return at != null && pickupDiffers(ctx.startAt, at);
}

/** Hora real confirmada por el empleado, o null si queda la pactada. */
function confirmedPickup(draft: Draft, ctx: PickupContext | undefined): Date | null {
  return ctx && draft.pickupChoice === "real" ? parsePickupTime(draft.pickedUpAt) : null;
}

/** Cargo sugerido por las horas de más (0 = no hay, null = falta la tarifa). */
export function suggestedPickupCharge(draft: Draft, ctx: PickupContext): number | null {
  const at = parsePickupTime(draft.pickedUpAt);
  if (!at) return 0;
  return earlyPickupCharge({
    agreed: ctx.startAt,
    actual: at,
    endAt: ctx.endAt,
    contractDays: parseDecimal(draft.pricing.days),
    dailyRate: parseDecimal(draft.pricing.dailyRate),
    extraHourPercent: parseDecimal(draft.pricing.extraHourPercent),
  });
}

/** Lo elegido para las horas de más; «sin cargo» si no las hay o ya están cubiertas. */
export function pickupReturnMode(draft: Draft, ctx: PickupContext | undefined): PickupReturnMode {
  const at = confirmedPickup(draft, ctx);
  if (!ctx || !at || at >= ctx.startAt || suggestedPickupCharge(draft, ctx) === 0) return "keep";
  return draft.pickupReturn;
}

function chargeTarget(draft: Draft, ctx: PickupContext | undefined): number {
  if (!ctx || pickupReturnMode(draft, ctx) !== "charge") return 0;
  if (draft.pickupCharge.trim() !== "") return Math.max(0, parseDecimal(draft.pickupCharge) ?? 0);
  return suggestedPickupCharge(draft, ctx) ?? 0;
}

/**
 * Aplica un cambio de la tarjeta y deja el total del contrato con el cargo que
 * corresponde: saca el que ya estaba sumado (`pickupChargeApplied`) y suma el
 * nuevo, así cambiar de idea nunca lo cobra dos veces.
 */
export function withPickup(draft: Draft, change: Partial<Draft>, ctx: PickupContext | undefined): Draft {
  const next = { ...draft, ...change };
  const total = parseDecimal(next.pricing.total);
  if (total == null) return { ...next, pickupChargeApplied: 0 };
  const target = chargeTarget(next, ctx);
  if (target === next.pickupChargeApplied) return next;
  const newTotal = roundMoney(total - next.pickupChargeApplied + target);
  const balance = computeBalance({
    total: newTotal,
    sena: parseDecimal(next.pricing.sena),
    paid: parseDecimal(next.pricing.paid),
  });
  return {
    ...next,
    pickupChargeApplied: target,
    pricing: {
      ...next.pricing,
      total: String(newTotal),
      ...(balance != null ? { balance: String(balance) } : {}),
    },
  };
}

/**
 * Borrador reabierto: sin una elección reciente, la hora vuelve a ser la de
 * ahora (el wizard se puede abrir un rato antes para ir cargando datos). Con
 * la firma ya hecha no se toca nada.
 */
export function refreshPickup(draft: Draft, nowWall: string, nowMs: number, ctx: PickupContext | undefined): Draft {
  if (draft.signatureKey || draft.signaturePendingId) return draft;
  if (draft.pickupChoice && nowMs - draft.pickupChosenAt <= CHOICE_TTL_MS) return draft;
  return withPickup(
    draft,
    { pickedUpAt: nowWall, pickupChoice: "", pickupChosenAt: 0, pickupReturn: "keep", pickupCharge: "" },
    ctx,
  );
}

export function pickupIssue(draft: Draft, ctx: PickupContext | undefined, now: Date): StepIssue | undefined {
  if (!pickupCardVisible(draft, ctx)) return undefined;
  if (!draft.pickupChoice) return { message: "Confirmá a qué hora sale el auto.", field: "pickup" };
  if (draft.pickupChoice === "agreed") return undefined;
  const at = parsePickupTime(draft.pickedUpAt);
  if (!at) return { message: "La hora en que salió el auto no es válida.", field: "pickedUpAt" };
  const issue = pickupTimeIssue(at, ctx.startAt, ctx.endAt, now);
  if (issue) return { message: issue, field: "pickedUpAt" };
  if (pickupReturnMode(draft, ctx) === "charge" && draft.pickupChargeApplied <= 0) {
    return { message: "Ingresá cuánto se cobra por las horas de más, o elegí «Sin cargo».", field: "pickupCharge" };
  }
  return undefined;
}

/** Fechas con las que queda el alquiler: lo que lee y firma el cliente. */
export function draftPeriod(draft: Draft, ctx: PickupContext): PickupContext {
  const at = confirmedPickup(draft, ctx);
  return at ? pickupPeriod(ctx.startAt, ctx.endAt, at, pickupReturnMode(draft, ctx)) : ctx;
}

export function draftDatesLabel(draft: Draft, ctx: PickupContext | undefined, fallback: string): string {
  if (!ctx) return fallback;
  const p = draftPeriod(draft, ctx);
  return `${formatDateTime(p.startAt)} → ${formatDateTime(p.endAt)}`;
}

export function pickupPayload(draft: Draft, ctx: PickupContext | undefined): PickupInput | undefined {
  const at = confirmedPickup(draft, ctx);
  if (!ctx || !at) return undefined;
  return {
    at: draft.pickedUpAt,
    returnMode: pickupReturnMode(draft, ctx),
    ...(draft.pickupChargeApplied > 0 ? { charge: draft.pickupChargeApplied } : {}),
  };
}
