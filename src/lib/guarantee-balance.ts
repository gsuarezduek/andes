import type { Prisma } from "@prisma/client";

/**
 * Qué movimientos de Caja cuentan para el saldo de una cuenta propia (v199).
 *
 * Una garantía mueve plata real dos veces: entra completa al tomarla (ingreso
 * `isGuarantee`) y sale lo devuelto (egreso `isGuarantee`, con
 * `guaranteeSourceId`). Lo que la empresa se queda ya es la diferencia entre
 * las dos. El ingreso "Diferencia no devuelta de garantía" / "Garantía
 * cobrada" (`type: income`, `isGuarantee: false`, con `guaranteeSourceId`) no
 * es plata nueva: es la reclasificación de esa diferencia como ingreso real,
 * para Movimientos, Reportes y el historial mensual (que excluyen la toma y la
 * devolución). Si el saldo lo sumara también, lo retenido quedaría contado dos
 * veces (JP Torres: +600.000 − 570.000 + 30.000 = 60.000, cuando quedaron
 * 30.000).
 *
 * Así una garantía activa suma completa, y una resuelta aporta solo lo que
 * realmente quedó (toma − devolución), en la cuenta donde entró y la cuenta
 * de donde salió cada parte. No se toca ningún dato.
 */
export const BALANCE_MOVEMENT_WHERE = {
  NOT: { type: "income", guaranteeSourceId: { not: null } },
} satisfies Prisma.CashMovementWhereInput;

/** Misma regla que `BALANCE_MOVEMENT_WHERE`, para filtrar en memoria. Pura y testeable. */
export function countsInAccountBalance(m: { type: string; guaranteeSourceId: string | null }): boolean {
  return !(m.type === "income" && m.guaranteeSourceId !== null);
}
