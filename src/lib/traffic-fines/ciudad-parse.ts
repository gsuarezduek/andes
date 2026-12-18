import { parse, type HTMLElement } from "node-html-parser";
import { parseAmount } from "@/lib/competitor-prices/quote-input";

/**
 * Lectura de la página de resultados del juzgado de tránsito de Ciudad de
 * Mendoza (Oracle APEX, página 4010 "Consulta de Actas"). SIN VERIFICAR
 * contra un acta real (v251): sin resultados el portal dice "No se
 * encontraron datos" (eso sí se vio); con actas se lee la tabla del reporte
 * por el nombre de sus columnas. Si hay filas y no se reconocen las columnas
 * del número de acta y la fecha, se tira `CiudadFormatError` para que la
 * revisión quede en error y se haga a mano: nunca se da por "sin multas" algo
 * que no se pudo leer.
 */

export type ParsedFine = {
  actaNumber: string;
  /** "YYYY-MM-DD" */
  dateKey: string;
  /** "HH:mm" o null si el portal no la da. */
  time: string | null;
  place: string | null;
  description: string | null;
  amount: number | null;
  raw: Record<string, string>;
};

export class CiudadFormatError extends Error {}

const NO_DATA = /no se encontraron datos/i;

const COLUMN_PATTERNS: { field: "acta" | "date" | "time" | "place" | "description" | "amount"; re: RegExp }[] = [
  { field: "time", re: /^hora/i },
  { field: "date", re: /fecha/i },
  { field: "acta", re: /acta|n[°º]|nro|n[uú]mero/i },
  { field: "place", re: /lugar|ubicaci|calle|direcci|domicilio/i },
  { field: "description", re: /infracci|motivo|descrip|concepto|falta|causa/i },
  { field: "amount", re: /importe|monto|total|deuda|valor/i },
];

function clean(text: string): string {
  return text.replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Monto de un portal o tipeado: "$ 12.345,67" → 12345.67, "60.000" → 60000,
 * "60,000.00" → 60000, "12345.67" → 12345.67. Un punto seguido de
 * exactamente 3 dígitos es separador de miles (así se escriben los pesos).
 */
export function parseArsAmount(text: string): number | null {
  return parseAmount(text.replace(/[^\d,.]/g, ""));
}

/** "05/11/2026 14:32" | "05/11/2026" | "2026-11-05" → { dateKey, time } */
export function parseFineDate(text: string): { dateKey: string; time: string | null } | null {
  let m = /(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(text);
  if (m) return { dateKey: `${m[1]}-${m[2]}-${m[3]}`, time: m[4] ? `${m[4]}:${m[5]}` : null };
  m = /(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:\D+(\d{1,2}):(\d{2}))?/.exec(text);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    const dateKey = `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return { dateKey, time: m[4] ? `${m[4].padStart(2, "0")}:${m[5]}` : null };
  }
  return null;
}

function parseTime(text: string): string | null {
  const m = /(\d{1,2}):(\d{2})/.exec(text);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/** La tabla del reporte: la que tiene encabezados y filas con datos. */
function findReportTable(root: HTMLElement): { headers: string[]; rows: string[][] } | null {
  for (const table of root.querySelectorAll("table")) {
    const headers = table.querySelectorAll("th").map((th) => clean(th.text));
    if (headers.length < 2) continue;
    const rows = table
      .querySelectorAll("tr")
      .map((tr) => tr.querySelectorAll("td").map((td) => clean(td.text)))
      .filter((cells) => cells.length >= 2 && cells.some((c) => c !== ""));
    if (rows.length > 0) return { headers, rows };
  }
  return null;
}

export function parseCiudadResults(html: string): ParsedFine[] {
  const root = parse(html);
  const table = findReportTable(root);
  if (!table) {
    if (NO_DATA.test(root.text)) return [];
    throw new CiudadFormatError("La página de resultados de Ciudad no tiene la tabla esperada.");
  }

  // Cada columna a lo sumo a un campo; el primer patrón que coincide gana.
  const columnOf: Partial<Record<(typeof COLUMN_PATTERNS)[number]["field"], number>> = {};
  table.headers.forEach((h, i) => {
    const hit = COLUMN_PATTERNS.find((p) => p.re.test(h) && columnOf[p.field] === undefined);
    if (hit) columnOf[hit.field] = i;
  });
  if (columnOf.acta === undefined || columnOf.date === undefined) {
    throw new CiudadFormatError(`Ciudad devolvió actas con columnas que Andes no reconoce: ${table.headers.join(" | ")}`);
  }

  const out: ParsedFine[] = [];
  for (const cells of table.rows) {
    // Filas con otra cantidad de celdas (totales, paginado) no son actas.
    if (cells.length !== table.headers.length) continue;
    const raw = Object.fromEntries(table.headers.map((h, i) => [h || `col${i}`, cells[i] ?? ""]));
    const actaNumber = cells[columnOf.acta].replace(/\s/g, "");
    const date = parseFineDate(cells[columnOf.date]);
    if (!actaNumber || !date) {
      throw new CiudadFormatError(`No se pudo leer el acta o la fecha de una fila de Ciudad: ${cells.join(" | ")}`);
    }
    const time = columnOf.time !== undefined ? parseTime(cells[columnOf.time]) ?? date.time : date.time;
    const pick = (f: "place" | "description") => (columnOf[f] !== undefined ? cells[columnOf[f]!] || null : null);
    out.push({
      actaNumber,
      dateKey: date.dateKey,
      time,
      place: pick("place"),
      description: pick("description"),
      amount: columnOf.amount !== undefined ? parseArsAmount(cells[columnOf.amount]) : null,
      raw,
    });
  }
  return out;
}
