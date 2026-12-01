import { roundMoney } from "@/lib/contract";

/**
 * Al resolver una garantía (`caja/guarantee-actions.ts`) salen como mucho dos
 * movimientos derivados (`guaranteeSourceId`): el egreso por lo devuelto
 * (`isGuarantee: true`) y el ingreso por lo que la empresa se queda
 * (`isGuarantee: false`). Siempre suman lo tomado.
 *
 * Si después se corrige el importe de uno (ej. se devolvió $97.000 y no
 * $100.000), el otro se ajusta para que la suma siga cerrando — el mismo
 * estado que habría quedado resolviéndola con el importe correcto.
 */
export type GuaranteeSide = "returned" | "kept";

export function guaranteeSideOf(m: { type: string; isGuarantee: boolean }): GuaranteeSide {
  return m.type === "expense" && m.isGuarantee ? "returned" : "kept";
}

export type CounterpartAction =
  | { action: "none" }
  | { action: "create"; amount: number }
  | { action: "update"; amount: number }
  | { action: "delete" };

export type GuaranteeRebalance =
  | { ok: true; returned: number; kept: number; counterpart: CounterpartAction }
  | { ok: false; error: string };

export function rebalanceGuarantee({
  total,
  side,
  newAmount,
  sameSideOthers,
  counterpartAmount,
}: {
  /** Lo tomado de garantía. */
  total: number;
  /** De qué lado es el movimiento que se edita. */
  side: GuaranteeSide;
  newAmount: number;
  /** Otros derivados del mismo lado (normalmente 0: hay uno por lado). */
  sameSideOthers: number;
  /** Importe del derivado del otro lado, o null si no hay. */
  counterpartAmount: number | null;
}): GuaranteeRebalance {
  const sideTotal = roundMoney(sameSideOthers + newAmount);
  if (sideTotal > total) {
    return {
      ok: false,
      error:
        side === "returned"
          ? "No podés devolver más de lo que se tomó de garantía."
          : "No podés cobrar más de lo que se tomó de garantía.",
    };
  }
  const other = roundMoney(total - sideTotal);
  const counterpart: CounterpartAction =
    counterpartAmount == null
      ? other > 0
        ? { action: "create", amount: other }
        : { action: "none" }
      : other === 0
        ? { action: "delete" }
        : other === counterpartAmount
          ? { action: "none" }
          : { action: "update", amount: other };
  return side === "returned"
    ? { ok: true, returned: sideTotal, kept: other, counterpart }
    : { ok: true, returned: other, kept: sideTotal, counterpart };
}
