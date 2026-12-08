import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest } from "@/lib/api/auth";
import { isReadOnlyTool } from "@/lib/api/tool-kit";
import { toolInputJsonSchema, toolsForActor } from "@/lib/api/read-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Índice de la API REST (v165): las mismas herramientas que el servidor MCP
 * (`/api/mcp`) que puede usar el token, cada una en `/api/v1/<nombre>` (las de
 * lectura con GET y query string o POST con JSON; las que escriben, v167, solo
 * POST). `Authorization: Bearer andes_…`.
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateApiRequest(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  return NextResponse.json({
    user: auth.actor.userName,
    scopes: auth.actor.scopes,
    usage:
      "Lectura: GET /api/v1/<tool>?param=valor (listas: repetir el parámetro o separar con comas) o POST con un JSON. Escritura: solo POST /api/v1/<tool> con un JSON.",
    tools: toolsForActor(auth.actor).map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      path: `/api/v1/${t.name}`,
      methods: isReadOnlyTool(t) ? ["GET", "POST"] : ["POST"],
      input_schema: toolInputJsonSchema(t),
    })),
  });
}
