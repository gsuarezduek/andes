/**
 * Validación del formulario "Configurar alertas" (v136). Pura, testeada en
 * `__tests__/alert-settings-form.test.ts`. Los umbrales propios de una
 * categoría × vista llegan como campos `override.<categoryId>.<offsetDays>`
 * (vacío = usa el general).
 */

export type ParsedAlertSettings = {
  settings: {
    diffThresholdPct: number;
    baseMode: "average" | "minimum";
    minCompetitorsWithPrice: number;
    stockoutThresholdPct: number;
    minCompetitorsQuoting: number;
    weeklyChangePct: number;
    ruleCheaper: boolean;
    rulePricier: boolean;
    ruleLowAvailability: boolean;
    ruleStale: boolean;
    ruleWeeklyChange: boolean;
    dailyHour: number;
    highOccupancyPct: number;
    lowOccupancyPct: number;
    targetMarginPct: number;
    scarcityMarginPct: number;
  };
  staleDays: number;
  overrides: { categoryId: string; offsetDays: number; diffThresholdPct: number }[];
};

const INT_FIELDS = [
  { key: "diffThresholdPct", label: "Umbral de diferencia", min: 1, max: 500 },
  { key: "minCompetitorsWithPrice", label: "Mínimo de competidores con precio", min: 1, max: 20 },
  { key: "stockoutThresholdPct", label: "Umbral de sin disponibilidad", min: 1, max: 100 },
  { key: "minCompetitorsQuoting", label: "Mínimo de competidores cotizando", min: 1, max: 20 },
  { key: "weeklyChangePct", label: "Umbral de variación semanal", min: 1, max: 500 },
  { key: "dailyHour", label: "Hora de la revisión diaria", min: 0, max: 23 },
  { key: "staleDays", label: "Días de precio vigente", min: 1, max: 90 },
  { key: "highOccupancyPct", label: "Ocupación alta", min: 1, max: 100 },
  { key: "lowOccupancyPct", label: "Ocupación baja", min: 0, max: 99 },
  { key: "targetMarginPct", label: "Margen objetivo", min: 0, max: 90 },
  { key: "scarcityMarginPct", label: "Margen con poca oferta", min: 0, max: 90 },
] as const;

function parseIntField(raw: string | null, label: string, min: number, max: number): number | { error: string } {
  const v = (raw ?? "").trim();
  if (!/^\d+$/.test(v)) return { error: `${label}: poné un número entero.` };
  const n = Number(v);
  if (n < min || n > max) return { error: `${label}: tiene que estar entre ${min} y ${max}.` };
  return n;
}

export function parseAlertSettingsForm(
  get: (key: string) => string | null,
  entries: [string, string][],
  known: { categoryIds: Set<string>; offsets: number[] },
): ParsedAlertSettings | { error: string } {
  const ints: Record<string, number> = {};
  for (const f of INT_FIELDS) {
    const n = parseIntField(get(f.key), f.label, f.min, f.max);
    if (typeof n === "object") return n;
    ints[f.key] = n;
  }
  if (ints.lowOccupancyPct >= ints.highOccupancyPct)
    return { error: "La ocupación baja tiene que ser menor que la alta." };
  const overrides: ParsedAlertSettings["overrides"] = [];
  for (const [name, raw] of entries) {
    if (!name.startsWith("override.")) continue;
    const [, categoryId, offsetRaw] = name.split(".");
    const offsetDays = Number(offsetRaw);
    if (!known.categoryIds.has(categoryId) || !known.offsets.includes(offsetDays)) continue;
    if (!raw.trim()) continue;
    const n = parseIntField(raw, "Umbral por categoría", 1, 500);
    if (typeof n === "object") return n;
    if (n !== ints.diffThresholdPct) overrides.push({ categoryId, offsetDays, diffThresholdPct: n });
  }
  const on = (k: string) => get(k) === "on";
  return {
    settings: {
      diffThresholdPct: ints.diffThresholdPct,
      baseMode: get("baseMode") === "minimum" ? "minimum" : "average",
      minCompetitorsWithPrice: ints.minCompetitorsWithPrice,
      stockoutThresholdPct: ints.stockoutThresholdPct,
      minCompetitorsQuoting: ints.minCompetitorsQuoting,
      weeklyChangePct: ints.weeklyChangePct,
      ruleCheaper: on("ruleCheaper"),
      rulePricier: on("rulePricier"),
      ruleLowAvailability: on("ruleLowAvailability"),
      ruleStale: on("ruleStale"),
      ruleWeeklyChange: on("ruleWeeklyChange"),
      dailyHour: ints.dailyHour,
      highOccupancyPct: ints.highOccupancyPct,
      lowOccupancyPct: ints.lowOccupancyPct,
      targetMarginPct: ints.targetMarginPct,
      scarcityMarginPct: ints.scarcityMarginPct,
    },
    staleDays: ints.staleDays,
    overrides,
  };
}
