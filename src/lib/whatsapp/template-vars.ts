/**
 * Variables de las plantillas rápidas de WhatsApp: `{{precio:polo}}`,
 * `{{franquicia:auto}}`, `{{entrega_hotel}}`, `{{entrega_aeropuerto}}`… Los valores los arma el servidor
 * (`template-values.ts`) desde la fuente única —tarifas de los autos,
 * Configuración → Condiciones y el catálogo de VikRentCar— y acá se reemplazan.
 *
 * Puro y sin `server-only`: lo usan el compositor del chat (al insertar con
 * "/" y para no dejar enviar un marcador sin valor), el editor de plantillas
 * (vista previa) y la revisión de montos fijos.
 */

export type TemplateVarKind = "money" | "percent" | "number";

export type TemplateVariable = {
  /** Lo que va entre llaves: "precio:polo", "franquicia:auto", "km_incluidos". */
  key: string;
  group: string;
  /** Para el selector del editor: "VW Polo 1.0 Automático 2026", "Autos"… */
  label: string;
  /** Valor ya formateado ("$ 85.000", "10%"); null = hoy no tiene valor. */
  value: string | null;
  /** Número para comparar contra los montos fijos de una plantilla vieja. */
  amount: number | null;
  kind: TemplateVarKind;
  /** Por qué no tiene valor, para mostrarlo en rojo. */
  missingReason?: string;
  /** Palabras que, cerca de un monto fijo, delatan esta variable ("polo", "hotel"). */
  hints: string[];
};

export type TemplateContext = {
  variables: TemplateVariable[];
  /** Día cuyas tarifas se usan en `precio:*`, "YYYY-MM-DD". */
  priceDate: string;
  /** La fecha salió de la consulta del chat (si no, es hoy). */
  priceDateFromInquiry: boolean;
};

export const EMPTY_TEMPLATE_CONTEXT: TemplateContext = { variables: [], priceDate: "", priceDateFromInquiry: false };

const MARKER = /\{\{\s*([a-z0-9_]+(?:\s*:\s*[a-z0-9_]+)?)\s*\}\}/gi;

const normalizeKey = (raw: string) => raw.toLowerCase().replace(/\s+/g, "");

/** Los datos de v149 usaban una sola llave; se siguen entendiendo. */
const LEGACY_MARKERS: Record<string, string> = {
  franquicia: "franquicia",
  franquicia_reducida: "franquicia_reducida",
  km_dia: "km_incluidos",
  km_extra: "km_extra",
};
const LEGACY = /(?<!\{)\{(franquicia_reducida|franquicia|km_dia|km_extra)\}(?!\})/g;

/** Pasa los `{dato}` viejos a `{{dato}}`. */
export function upgradeLegacyMarkers(text: string): string {
  return text.replace(LEGACY, (_, name: string) => `{{${LEGACY_MARKERS[name]}}}`);
}

export type Marker = { key: string; start: number; end: number; raw: string };

export function findMarkers(text: string): Marker[] {
  return [...text.matchAll(MARKER)].map((m) => ({
    key: normalizeKey(m[1]),
    start: m.index,
    end: m.index + m[0].length,
    raw: m[0],
  }));
}

/** Reemplaza cada variable con valor; las que no tienen quedan como marcador. */
export function fillTemplate(text: string, ctx: TemplateContext): string {
  const byKey = new Map(ctx.variables.map((v) => [v.key, v]));
  return upgradeLegacyMarkers(text).replace(MARKER, (raw, key: string) => byKey.get(normalizeKey(key))?.value ?? raw);
}

/** Por qué un marcador no se pudo reemplazar. */
export function missingMessage(key: string, ctx: TemplateContext): string {
  const variable = ctx.variables.find((v) => v.key === key);
  if (variable) return variable.missingReason ?? "sin valor cargado";
  if (key.startsWith("precio:")) return "no hay ningún modelo activo con ese nombre (¿se dio de baja?)";
  return "no existe ese dato";
}

/** Marcadores que siguen en el texto, con el motivo. Un mensaje con alguno no se envía. */
export function unresolvedMarkers(text: string, ctx: TemplateContext): (Marker & { reason: string })[] {
  return findMarkers(text).map((m) => ({ ...m, reason: missingMessage(m.key, ctx) }));
}

/**
 * Lo que ve el modelo en lugar de un `{{dato}}` sin valor: el marcador nunca le
 * llega (lo repetiría o inventaría un monto).
 */
export const MISSING_VALUE_FOR_MODEL =
  "[dato no disponible: no lo informes ni lo inventes; si el cliente lo necesita, derivá a una persona]";

/**
 * Para los textos que van al prompt del bot (políticas y ejemplos): reemplaza
 * cada variable con su valor y las que no tienen valor por un aviso, nunca por
 * el marcador. Devuelve cuáles faltaron, para registrarlo.
 */
export function fillForModel(text: string, ctx: TemplateContext): { text: string; missing: { key: string; reason: string }[] } {
  const filled = fillTemplate(text, ctx);
  const missing = unresolvedMarkers(filled, ctx).map(({ key, reason }) => ({ key, reason }));
  return { text: missing.length > 0 ? filled.replace(MARKER, MISSING_VALUE_FOR_MODEL) : filled, missing };
}

/** ¿Quedó algún `{{dato}}` sin reemplazar? Para el control del servidor, que no tiene el contexto. */
export function hasUnresolvedMarker(text: string): boolean {
  return findMarkers(text).length > 0;
}

/** Parte un texto en tramos normales y marcadores, para pintarlos. */
export function splitByMarkers(text: string): { text: string; marker: boolean }[] {
  const parts: { text: string; marker: boolean }[] = [];
  let last = 0;
  for (const m of findMarkers(text)) {
    if (m.start > last) parts.push({ text: text.slice(last, m.start), marker: false });
    parts.push({ text: m.raw, marker: true });
    last = m.end;
  }
  if (last < text.length) parts.push({ text: text.slice(last), marker: false });
  return parts;
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Palabras que no identifican un modelo: motor, año, caja. */
const NOISE_WORDS = new Set(["automatico", "automatica", "manual", "mt", "at", "cvt"]);

/**
 * Nombre corto de un modelo para la variable: "Polo 1.0 Automático 2026" →
 * "polo", "Cronos Full" → "cronos_full", "Kwid Iconic 1.0" → "kwid_iconic".
 * Saca cilindrada, año y tipo de caja. Vacío si no queda nada.
 */
export function modelSlug(model: string): string {
  return plain(model)
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/\d/.test(w) && !NOISE_WORDS.has(w))
    .join("_");
}

// ---------------------------------------------------------------------------
// Revisión de montos fijos: detecta "$ 27.500", "10%" o "200 km" escritos a
// mano y propone la variable que hoy vale lo mismo.
// ---------------------------------------------------------------------------

export type FixedAmountProposal = {
  start: number;
  end: number;
  original: string;
  kind: TemplateVarKind | "legacy";
  /** Variables que hoy valen exactamente ese monto. */
  candidates: string[];
  /** La que se propone (null = ninguna coincide o hay empate: elige la persona). */
  suggested: string | null;
};

const MONEY = /\$\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?/g;
const PERCENT = /(\d+(?:[.,]\d+)?)\s?%/g;
const KM = /(\d+)\s?km\b/gi;

function parseMoney(int: string, dec: string | undefined): number {
  return Number(int.replaceAll(".", "")) + (dec ? Number(`0.${dec}`) : 0);
}

/** Texto alrededor del monto, sin acentos: es donde aparecen "Polo", "hotel", "camioneta". */
function windowAround(text: string, start: number, end: number): string {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const lineEndRaw = text.indexOf("\n", end);
  const lineEnd = lineEndRaw < 0 ? text.length : lineEndRaw;
  return plain(text.slice(Math.max(lineStart, start - 80), Math.min(lineEnd, end + 30)));
}

function pickSuggestion(candidates: TemplateVariable[], around: string): string | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0].key;
  const scored = candidates.map((c) => ({
    key: c.key,
    score: c.hints.filter((h) => around.includes(h)).length,
    plain: !c.key.includes(":"),
  }));
  const best = Math.max(...scored.map((s) => s.score));
  let top = scored.filter((s) => s.score === best);
  if (top.length > 1) {
    const plainOnes = top.filter((s) => s.plain);
    if (plainOnes.length === 1) top = plainOnes;
  }
  return top.length === 1 ? top[0].key : null;
}

/** Montos fijos y datos viejos (`{franquicia}`) de una plantilla, con la variable propuesta. */
export function detectFixedAmounts(text: string, ctx: TemplateContext): FixedAmountProposal[] {
  const proposals: FixedAmountProposal[] = [];
  const taken: [number, number][] = [];
  const free = (s: number, e: number) => taken.every(([a, b]) => e <= a || s >= b);

  for (const m of text.matchAll(LEGACY)) {
    const key = LEGACY_MARKERS[m[1]];
    proposals.push({ start: m.index, end: m.index + m[0].length, original: m[0], kind: "legacy", candidates: [key], suggested: key });
    taken.push([m.index, m.index + m[0].length]);
  }
  for (const m of findMarkers(text)) taken.push([m.start, m.end]);

  const scan = (re: RegExp, kind: TemplateVarKind, toNumber: (m: RegExpMatchArray) => number, keep?: (around: string) => boolean) => {
    for (const m of text.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (!free(start, end)) continue;
      const around = windowAround(text, start, end);
      if (keep && !keep(around)) continue;
      const amount = toNumber(m);
      const candidates = ctx.variables.filter(
        (v) => v.kind === kind && v.amount != null && Math.abs(v.amount - amount) < 0.5,
      );
      // "200 km" solo cuenta si coincide con los km incluidos.
      if (kind === "number" && candidates.length === 0) continue;
      proposals.push({
        start,
        end,
        original: m[0],
        kind,
        candidates: candidates.map((c) => c.key),
        suggested: pickSuggestion(candidates, around),
      });
      taken.push([start, end]);
    }
  };

  scan(MONEY, "money", (m) => parseMoney(m[1], m[2]));
  scan(PERCENT, "percent", (m) => Number(m[1].replace(",", ".")));
  scan(KM, "number", (m) => Number(m[1]), (around) => /\b(dia|diarios?|por dia)\b/.test(around));

  return proposals.sort((a, b) => a.start - b.start);
}

/**
 * Aplica los reemplazos elegidos (`start`/`original` de la propuesta → variable).
 * Si el texto cambió desde la revisión y algún tramo ya no coincide, devuelve null.
 */
export function applyReplacements(
  text: string,
  replacements: { start: number; original: string; key: string }[],
): string | null {
  let out = text;
  for (const r of [...replacements].sort((a, b) => b.start - a.start)) {
    if (out.slice(r.start, r.start + r.original.length) !== r.original) return null;
    out = `${out.slice(0, r.start)}{{${r.key}}}${out.slice(r.start + r.original.length)}`;
  }
  return out;
}
