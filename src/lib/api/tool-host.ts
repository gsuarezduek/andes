import "server-only";
import type { ApiActor } from "@/lib/api/auth";
import type { McpToolHost } from "@/lib/api/mcp-protocol";
import { READ_TOOLS, findReadTool, runReadTool, toolInputJsonSchema } from "@/lib/api/read-tools";

/** Las herramientas de solo lectura, atadas al usuario del token (v165). */
export function createToolHost(actor: ApiActor): McpToolHost {
  return {
    list: () =>
      READ_TOOLS.map((t) => ({
        name: t.name,
        title: t.title,
        description: t.description,
        inputSchema: toolInputJsonSchema(t),
      })),
    async call(name, args) {
      const tool = findReadTool(name);
      if (!tool) return null;
      try {
        return await runReadTool(tool, args, actor);
      } catch (e) {
        console.error(`[api] tool ${name} failed`, e);
        return { ok: false, error: "Error interno al consultar Andes. Probá de nuevo en un rato." };
      }
    },
  };
}
