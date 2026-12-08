import "server-only";
import type { ApiActor } from "@/lib/api/auth";
import type { McpToolHost } from "@/lib/api/mcp-protocol";
import { isReadOnlyTool } from "@/lib/api/tool-kit";
import { findTool, runTool, toolInputJsonSchema, toolsForActor } from "@/lib/api/read-tools";

/** Las herramientas que puede usar el token, atadas a su usuario (v165, v167). */
export function createToolHost(actor: ApiActor): McpToolHost {
  return {
    list: () =>
      toolsForActor(actor).map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: toolInputJsonSchema(t),
        readOnly: isReadOnlyTool(t),
        destructive: t.destructive,
      })),
    async call(name, args) {
      const tool = findTool(name);
      if (!tool) return null;
      try {
        return await runTool(tool, args, actor);
      } catch (e) {
        console.error(`[api] tool ${name} failed`, e);
        return { ok: false, error: "Error interno de Andes. Probá de nuevo en un rato." };
      }
    },
  };
}
