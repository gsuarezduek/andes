import type { ReactNode } from "react";

const TONES = {
  payment: "border-sky-500/30 bg-sky-500/10 text-sky-800 dark:text-sky-300",
  income: "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  debt: "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  offset: "border-violet-500/30 bg-violet-500/10 text-violet-800 dark:text-violet-300",
} as const;

/**
 * Cartel de color debajo del título de cada formulario de cuenta corriente
 * (Pago / Cobro directo / Deuda / Compensación) que explica qué significa ese
 * botón. Pedido del dueño: los empleados confundían ingreso con egreso.
 */
export function MovementExplainer({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) {
  return <div className={`rounded-lg border p-3 text-xs leading-relaxed ${TONES[tone]}`}>{children}</div>;
}
