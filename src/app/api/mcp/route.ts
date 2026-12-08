import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiRequest } from "@/lib/api/auth";
import { createToolHost } from "@/lib/api/tool-host";
import { JSONRPC_PARSE_ERROR, handleMcpPayload, jsonRpcError } from "@/lib/api/mcp-protocol";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Servidor MCP (v165): consultas de Andes y, con permiso, carga de Caja (v167). Transporte
 * "Streamable HTTP" sin estado (cada POST se contesta con JSON, sin sesión ni
 * SSE). Autenticación: `Authorization: Bearer andes_…`, un token creado en
 * Configuración → Acceso para agentes. Excluido del proxy de sesión
 * (`src/proxy.ts`): el token se valida acá.
 */
export async function POST(req: NextRequest) {
  const auth = await authenticateApiRequest(req);
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error },
      { status: auth.status, headers: { "WWW-Authenticate": 'Bearer realm="andes"' } },
    );
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json(jsonRpcError(null, JSONRPC_PARSE_ERROR, "JSON inválido"), { status: 400 });
  }

  const response = await handleMcpPayload(payload, createToolHost(auth.actor));
  if (response === null) return new NextResponse(null, { status: 202 });
  return NextResponse.json(response);
}

// Sin stream de servidor a cliente ni sesiones que cerrar.
export function GET() {
  return NextResponse.json({ error: "Usá POST (MCP Streamable HTTP, sin SSE)." }, { status: 405, headers: { Allow: "POST" } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
