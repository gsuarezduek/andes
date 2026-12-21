import type { PriceCategory } from "@/lib/usd-pricing/core";

/** Color de cada categoría de día en las grillas de Precios en USD (v267). */
export const CATEGORY_CELL: Record<PriceCategory, string> = {
  highBase: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  highSpecial: "bg-orange-500/30 text-orange-950 dark:text-orange-100",
  lowBase: "",
  lowSpecial: "bg-sky-500/20 text-sky-900 dark:text-sky-200",
};

/** Muestra del color (leyenda y calendario chico). */
export const CATEGORY_SWATCH: Record<PriceCategory, string> = {
  highBase: "bg-amber-500/40",
  highSpecial: "bg-orange-500/70",
  lowBase: "bg-foreground/10",
  lowSpecial: "bg-sky-500/50",
};
