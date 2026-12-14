import { formatDateInput } from "@/lib/datetime";
import { emptyCurrencyTotals, type Currency, type CurrencyTotals } from "@/lib/currency";

type DayRow = { type: "income" | "expense"; createdAt: Date; amount: number; currency: Currency };

export type MovementDayGroup<T> = {
  /** "YYYY-MM-DD" en hora de Mendoza (el día en que entró o salió la plata). */
  dayKey: string;
  rows: T[];
  income: CurrencyTotals;
  expense: CurrencyTotals;
};

/**
 * Movimientos de Caja agrupados por día (v215): una sola lista, del día más
 * reciente al más viejo y, adentro, del último cargado al primero; con lo
 * que entró y salió ese día por moneda (pesos y dólares nunca se suman). Un
 * movimiento cuenta en el día de su `createdAt` (la fecha elegida al
 * cargarlo, v163), igual que el filtro de período.
 */
export function groupMovementsByDay<T extends DayRow>(rows: T[]): MovementDayGroup<T>[] {
  const byDay = new Map<string, MovementDayGroup<T>>();
  const sorted = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  for (const row of sorted) {
    const dayKey = formatDateInput(row.createdAt);
    let group = byDay.get(dayKey);
    if (!group) {
      group = { dayKey, rows: [], income: emptyCurrencyTotals(), expense: emptyCurrencyTotals() };
      byDay.set(dayKey, group);
    }
    group.rows.push(row);
    group[row.type][row.currency] += row.amount;
  }
  return [...byDay.values()];
}

const LONG_DAY = new Intl.DateTimeFormat("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/** Título de un día: «Hoy», «Ayer» o «Jueves 10 de diciembre» (con el año si no es el actual). */
export function dayHeading(dayKey: string, todayKey: string): string {
  if (dayKey === todayKey) return "Hoy";
  const date = new Date(`${dayKey}T00:00:00.000Z`);
  const yesterday = new Date(`${todayKey}T00:00:00.000Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (date.getTime() === yesterday.getTime()) return "Ayer";
  const text = LONG_DAY.format(date).replace(",", "");
  const withYear = dayKey.slice(0, 4) === todayKey.slice(0, 4) ? text : `${text} de ${dayKey.slice(0, 4)}`;
  return withYear.charAt(0).toUpperCase() + withYear.slice(1);
}
