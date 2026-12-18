import { formatDateInput, formatTime } from "@/lib/datetime";
import { parseArsAmount, parseFineDate, type ParsedFine } from "@/lib/traffic-fines/ciudad-parse";
import { normalizePlate } from "@/lib/traffic-fines/plate";

/**
 * Consulta de infracciones del juzgado de tránsito de Guaymallén (v252). Es
 * la búsqueda pública de su Ventanilla Única
 * (ventanillaunica.guaymallen.gob.ar/multas), sin captcha: la misma página
 * llama a `/api/infracciones?tipo=D&valor=<patente>` y recibe JSON
 * (`{ success, data: [{ NroActa, Fecha, Dominio, DescripcionActa,
 * Infraccion, ImporteTotal, Vencimiento, … }] }`). Probado contra el portal
 * real con una patente inexistente (`data: []`); la lectura de un acta real
 * está SIN VERIFICAR (los nombres de los campos salen del código de la
 * página). Si una fila no trae número de acta o fecha legible, se tira
 * `GuaymallenFormatError`: nunca se da por "sin multas" algo que no se leyó.
 */

const ENDPOINT = "https://ventanillaunica.guaymallen.gob.ar/api/infracciones";
const USER_AGENT = "Mozilla/5.0 (compatible; Andes/1.0)";
const TIMEOUT_MS = 30_000;

export class GuaymallenFormatError extends Error {}

type GuaymallenResponse = { success?: boolean; error?: string; data?: unknown };

function text(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/**
 * Fecha del acta en hora de Mendoza. Si viene con zona (`…Z`, `-03:00`) se
 * pasa a hora local; una hora 00:00 se toma como "sin hora" (el portal suele
 * dar solo el día, y así el cruce mira el día entero).
 */
export function parseGuaymallenDate(value: string): { dateKey: string; time: string | null } | null {
  let parsed: { dateKey: string; time: string | null } | null;
  if (/T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const d = new Date(value);
    parsed = Number.isNaN(d.getTime()) ? null : { dateKey: formatDateInput(d), time: formatTime(d) };
  } else {
    parsed = parseFineDate(value);
  }
  if (parsed && parsed.time === "00:00") parsed = { ...parsed, time: null };
  return parsed;
}

function parseAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const t = text(value);
  if (!t) return null;
  // "12345.67" (como lo lee la página con parseFloat) o "$ 12.345,67".
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : parseArsAmount(t);
}

export function parseGuaymallenResults(body: GuaymallenResponse, plate: string): ParsedFine[] {
  if (!body.success) throw new Error(`Guaymallén: ${body.error || "la consulta no se aceptó"}`);
  if (body.data == null) return [];
  if (!Array.isArray(body.data)) throw new GuaymallenFormatError("Guaymallén devolvió una respuesta que Andes no reconoce.");
  const wanted = normalizePlate(plate);
  const out: ParsedFine[] = [];
  for (const item of body.data as Record<string, unknown>[]) {
    // La búsqueda es por patente; una fila de otro dominio no es de este auto.
    const dominio = normalizePlate(text(item.Dominio));
    if (dominio && dominio !== wanted) continue;
    const actaNumber = text(item.NroActa).replace(/\s/g, "");
    const date = parseGuaymallenDate(text(item.Fecha));
    if (!actaNumber || !date) {
      throw new GuaymallenFormatError(`No se pudo leer el acta o la fecha de una infracción de Guaymallén: ${JSON.stringify(item).slice(0, 300)}`);
    }
    const description = text(item.DescripcionActa) || null;
    const code = text(item.Infraccion);
    out.push({
      actaNumber,
      dateKey: date.dateKey,
      time: date.time,
      place: null,
      description: description && code ? `${description} (cód. ${code})` : description || (code ? `Infracción cód. ${code}` : null),
      amount: parseAmount(item.ImporteTotal),
      raw: Object.fromEntries(Object.entries(item).map(([k, v]) => [k, text(v)])),
    });
  }
  return out;
}

export async function queryGuaymallenByPlate(plate: string): Promise<ParsedFine[]> {
  const valor = normalizePlate(plate);
  const res = await fetch(`${ENDPOINT}?tipo=D&valor=${encodeURIComponent(valor)}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Guaymallén respondió ${res.status}`);
  let body: GuaymallenResponse;
  try {
    body = (await res.json()) as GuaymallenResponse;
  } catch {
    throw new GuaymallenFormatError("Guaymallén no devolvió JSON (¿cambió el portal?).");
  }
  return parseGuaymallenResults(body, valor);
}
