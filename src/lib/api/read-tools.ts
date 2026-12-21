import "server-only";
import { z } from "zod";
import type { ApiActor } from "@/lib/api/auth";
import { ToolInputError, type ApiTool } from "@/lib/api/tool-kit";
import { CASH_TOOLS } from "@/lib/api/tools/cash";
import { RENTAL_TOOLS } from "@/lib/api/tools/rentals";
import { FLEET_TOOLS } from "@/lib/api/tools/fleet";
import { ROOM_TOOLS } from "@/lib/api/tools/rooms";
import { TASK_TOOLS } from "@/lib/api/tools/tasks";
import { REPORT_TOOLS } from "@/lib/api/tools/reports";
import { CASH_WRITE_TOOLS } from "@/lib/api/tools/cash-write";
import { FUND_READ_TOOLS, FUND_WRITE_TOOLS } from "@/lib/api/tools/funds";
import { PRICING_READ_TOOLS, PRICING_WRITE_TOOLS } from "@/lib/api/tools/pricing";

/**
 * Herramientas de la API para agentes. Una sola lista que exponen el servidor
 * MCP (`/api/mcp`, `tools/list` y `tools/call`) y el REST
 * (`/api/v1/<herramienta>`).
 *
 * - `READ_TOOLS` (v165, v166): solo lectura, alcance `read`, todo token las ve.
 * - `WRITE_TOOLS` (v167): escriben; cada una pide el alcance de su área
 *   (`cash:write`…) y solo aparece para un token que lo tenga.
 *
 * Cada área vive en `src/lib/api/tools/`. Todas reusan las mismas consultas
 * (y altas) que las pantallas, así lo que ve y carga un agente coincide con la
 * app, y respetan las cuentas "Solo Finanzas" según el usuario del token.
 */

export const READ_TOOLS: ApiTool[] = [
  ...RENTAL_TOOLS,
  ...CASH_TOOLS,
  ...FUND_READ_TOOLS,
  ...FLEET_TOOLS,
  ...ROOM_TOOLS,
  ...TASK_TOOLS,
  ...REPORT_TOOLS,
  ...PRICING_READ_TOOLS,
];

export const WRITE_TOOLS: ApiTool[] = [...CASH_WRITE_TOOLS, ...FUND_WRITE_TOOLS, ...PRICING_WRITE_TOOLS];

const ALL_TOOLS: ApiTool[] = [...READ_TOOLS, ...WRITE_TOOLS];

export function canUseTool(tool: ApiTool, actor: Pick<ApiActor, "scopes">): boolean {
  return actor.scopes.includes(tool.scope);
}

/** Las herramientas que puede usar el token. */
export function toolsForActor(actor: Pick<ApiActor, "scopes">): ApiTool[] {
  return ALL_TOOLS.filter((t) => canUseTool(t, actor));
}

export function findTool(name: string): ApiTool | undefined {
  return ALL_TOOLS.find((t) => t.name === name);
}

/** JSON Schema del input (para `tools/list` de MCP y el índice REST). */
export function toolInputJsonSchema(tool: ApiTool): Record<string, unknown> {
  const schema = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export type ToolRunResult = { ok: true; data: unknown } | { ok: false; error: string };

/**
 * Corre la herramienta si el token tiene su alcance, con los argumentos
 * validados. Un error de uso vuelve como `{ ok: false }`.
 */
export async function runTool(tool: ApiTool, rawArgs: unknown, actor: ApiActor): Promise<ToolRunResult> {
  if (!canUseTool(tool, actor)) {
    return { ok: false, error: `Este token no tiene permiso para ${tool.name} (necesita el alcance "${tool.scope}").` };
  }
  const parsed = tool.input.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "(argumentos)"}: ${i.message}`);
    return { ok: false, error: `Argumentos inválidos — ${issues.join("; ")}` };
  }
  try {
    return { ok: true, data: await (tool.run as (a: unknown, actor: ApiActor) => Promise<unknown>)(parsed.data, actor) };
  } catch (e) {
    if (e instanceof ToolInputError) return { ok: false, error: e.message };
    throw e;
  }
}
