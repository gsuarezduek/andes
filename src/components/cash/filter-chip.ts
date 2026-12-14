/**
 * Forma de chip de los filtros de Movimientos (v215): período, cuenta,
 * categoría y exportar comparten alto y borde; prendido (con un filtro
 * distinto del de por defecto) se marca. Puro, sin directiva.
 */
export function filterChipClass(active: boolean, extra = ""): string {
  return `inline-flex h-10 max-w-full shrink-0 items-center gap-1 rounded-full border bg-transparent px-3.5 text-sm outline-none transition-colors focus-visible:border-foreground/50 ${
    active
      ? "border-foreground/60 bg-foreground/5 font-medium text-foreground"
      : "border-foreground/15 text-foreground/70 hover:bg-foreground/5"
  } ${extra}`.trim();
}
