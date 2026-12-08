import { z } from "zod";
import type { CurrencyTotals } from "@/lib/currency";
import { formatDateTime, mendozaWallTimeToUtc } from "@/lib/datetime";
import type { ApiActor } from "@/lib/api/auth";
import { API_SCOPES, type ApiScope } from "@/lib/api/token-format";

/**
 * Piezas comunes de las herramientas de la API para agentes (v165, v166):
 * cómo se define una herramienta y los helpers de fechas/montos que comparten
 * las de cada área (`src/lib/api/tools/*`).
 */

export type ApiTool = {
  name: string;
  title: string;
  description: string;
  /** Alcance que necesita el token (v167). Las de lectura, `read`. */
  scope: ApiScope;
  /** Borra algo (v168): el cliente MCP puede pedir confirmación antes. */
  destructive?: boolean;
  input: z.ZodObject;
  run: (args: never, actor: ApiActor) => Promise<unknown>;
};

export function defineTool<S extends z.ZodObject>(tool: {
  name: string;
  title: string;
  description: string;
  scope?: ApiScope;
  destructive?: boolean;
  input: S;
  run: (args: z.output<S>, actor: ApiActor) => Promise<unknown>;
}): ApiTool {
  return { ...tool, scope: tool.scope ?? API_SCOPES.read } as unknown as ApiTool;
}

export function isReadOnlyTool(tool: Pick<ApiTool, "scope">): boolean {
  return tool.scope === API_SCOPES.read;
}

/** Error de uso que se le devuelve tal cual al agente (no es una falla del servidor). */
export class ToolInputError extends Error {}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
export const dayKey = (what: string) =>
  z.string().regex(DAY_KEY, "Formato YYYY-MM-DD").describe(`${what} (YYYY-MM-DD, día en hora de Mendoza, inclusive)`);

export const MAX_RANGE_DAYS = 366;

export function assertRange(from: string, to: string): void {
  if (from > to) throw new ToolInputError("`from` no puede ser posterior a `to`.");
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days > MAX_RANGE_DAYS) throw new ToolInputError(`El rango no puede superar ${MAX_RANGE_DAYS} días.`);
}

export function addDays(key: string, n: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** [inicio, fin) en UTC de un rango de días de Mendoza. */
export function dayRangeUtc(from: string, to: string): { start: Date; end: Date } {
  return { start: mendozaWallTimeToUtc(`${from}T00:00`), end: mendozaWallTimeToUtc(`${addDays(to, 1)}T00:00`) };
}

export function when(d: Date | null): { iso: string; local: string } | null {
  return d ? { iso: d.toISOString(), local: formatDateTime(d) } : null;
}

export function appUrl(path: string): string | null {
  const base = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  return base ? `${base}${path}` : null;
}

export function totalsView(t: CurrencyTotals) {
  return { ars: t.ars, usd: t.usd };
}
