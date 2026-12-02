import type { ComparisonRow } from "./comparison";
import { addDaysToKey } from "./manual";

/**
 * Control de calidad de la carga semanal (v140, mejora 8 del spec de
 * alertas). Pura, testeada en `__tests__/quality.test.ts`. Por competidor
 * ACTIVO × categoría × vista: cotizado, limitada, sin disponibilidad o
 * faltante. Faltante = no hay precio ni "sin disponibilidad" cotizado dentro
 * de los días de precio vigente (una celda vieja también falta: no se
 * confunde un olvido con falta de stock).
 */

export type QualityStatus = "quoted" | "limited" | "unavailable" | "missing";

export type QualityItem = {
  competitorId: string;
  competitorName: string;
  categoryId: string;
  categoryLabel: string;
  status: QualityStatus;
  /** Faltante con un dato viejo: cuándo se cotizó por última vez en esta ventana. */
  lastQuotedAt: Date | null;
};

export type QualityView = {
  offsetDays: number;
  /** Retiro y devolución sugeridos para completar los faltantes ("YYYY-MM-DD"). */
  pickupKey: string;
  returnKey: string;
  total: number;
  counts: Record<QualityStatus, number>;
  missing: QualityItem[];
};

export function buildQualityView(
  rows: ComparisonRow[],
  competitors: { id: string; name: string }[],
  opts: { offsetDays: number; targetKey: string; rentalDays: number },
): QualityView {
  const counts: Record<QualityStatus, number> = { quoted: 0, limited: 0, unavailable: 0, missing: 0 };
  const missing: QualityItem[] = [];
  for (const row of rows) {
    for (const c of competitors) {
      const cell = row.cells[c.id];
      const status: QualityStatus =
        !cell || cell.stale
          ? "missing"
          : cell.availability === "unavailable"
            ? "unavailable"
            : cell.availability === "limited"
              ? "limited"
              : "quoted";
      counts[status] += 1;
      if (status === "missing") {
        missing.push({
          competitorId: c.id,
          competitorName: c.name,
          categoryId: row.categoryId,
          categoryLabel: row.categoryLabel,
          status,
          lastQuotedAt: cell?.checkedAt ?? null,
        });
      }
    }
  }
  return {
    offsetDays: opts.offsetDays,
    pickupKey: opts.targetKey,
    returnKey: addDaysToKey(opts.targetKey, Math.max(1, opts.rentalDays)),
    total: rows.length * competitors.length,
    counts,
    missing,
  };
}
