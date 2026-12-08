import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest } from "@/lib/api/auth";
import { findReadTool, runReadTool, toolInputJsonSchema } from "@/lib/api/read-tools";
import { queryToArgs } from "@/lib/api/query-args";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Una herramienta de solo lectura por REST (v165), ej.
 * `GET /api/v1/list_rentals?from=2026-12-01&to=2026-12-31`. Mismo código y
 * mismos permisos que el servidor MCP. Ver el índice en `/api/v1`.
 */
async function handle(req: NextRequest, toolName: string, readArgs: () => Promise<unknown>) {
  const auth = await authenticateApiRequest(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const tool = findReadTool(toolName);
  if (!tool) return NextResponse.json({ error: `Herramienta desconocida: ${toolName}. Ver /api/v1.` }, { status: 404 });

  let args: unknown;
  try {
    args = await readArgs();
  } catch {
    return NextResponse.json({ error: "El cuerpo tiene que ser un JSON." }, { status: 400 });
  }

  try {
    const result = await runReadTool(tool, args, auth.actor);
    return result.ok ? NextResponse.json(result.data) : NextResponse.json({ error: result.error }, { status: 400 });
  } catch (e) {
    console.error(`[api] tool ${toolName} failed`, e);
    return NextResponse.json({ error: "Error interno al consultar Andes." }, { status: 500 });
  }
}

export async function GET(req: NextRequest, ctx: RouteContext<"/api/v1/[tool]">) {
  const { tool } = await ctx.params;
  const def = findReadTool(tool);
  return handle(req, tool, async () => (def ? queryToArgs(req.nextUrl.searchParams, toolInputJsonSchema(def)) : {}));
}

export async function POST(req: NextRequest, ctx: RouteContext<"/api/v1/[tool]">) {
  const { tool } = await ctx.params;
  return handle(req, tool, async () => {
    const text = await req.text();
    return text.trim() ? JSON.parse(text) : {};
  });
}
