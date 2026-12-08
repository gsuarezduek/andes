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

/**
 * Herramientas de solo lectura de la API para agentes (v165, v166). Una sola
 * lista que exponen el servidor MCP (`/api/mcp`, `tools/list` y `tools/call`)
 * y el REST (`/api/v1/<herramienta>`). Ninguna escribe nada.
 *
 * Cada área vive en `src/lib/api/tools/`. Todas reusan las mismas consultas
 * que las pantallas, así lo que ve un agente coincide con lo que ve la app, y
 * respetan las cuentas "Solo Finanzas" según el usuario del token.
 */

export type ReadTool = ApiTool;

export const READ_TOOLS: ReadTool[] = [
  ...RENTAL_TOOLS,
  ...CASH_TOOLS,
  ...FLEET_TOOLS,
  ...ROOM_TOOLS,
  ...TASK_TOOLS,
  ...REPORT_TOOLS,
];

export function findReadTool(name: string): ReadTool | undefined {
  return READ_TOOLS.find((t) => t.name === name);
}

/** JSON Schema del input (para `tools/list` de MCP y el índice REST). */
export function toolInputJsonSchema(tool: ReadTool): Record<string, unknown> {
  const schema = z.toJSONSchema(tool.input, { io: "input" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

export type ToolRunResult = { ok: true; data: unknown } | { ok: false; error: string };

/** Valida los argumentos y corre la herramienta. Un error de uso vuelve como `{ ok: false }`. */
export async function runReadTool(tool: ReadTool, rawArgs: unknown, actor: ApiActor): Promise<ToolRunResult> {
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
