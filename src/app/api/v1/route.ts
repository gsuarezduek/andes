import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest } from "@/lib/api/auth";
import { READ_TOOLS, toolInputJsonSchema } from "@/lib/api/read-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Índice de la API REST de solo lectura (v165): las mismas herramientas que el
 * servidor MCP (`/api/mcp`), cada una en `/api/v1/<nombre>` (GET con query
 * string o POST con JSON). `Authorization: Bearer andes_…`.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateApiRequest(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({
    user: auth.actor.userName,
    usage: "GET /api/v1/<tool>?param=valor (listas: repetir el parámetro o separar con comas) o POST /api/v1/<tool> con un JSON.",
    tools: READ_TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      path: `/api/v1/${t.name}`,
      input_schema: toolInputJsonSchema(t),
    })),
  });
}
