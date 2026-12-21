/**
 * Servidor MCP mínimo (v165): JSON-RPC 2.0 sobre "Streamable HTTP" sin estado
 * — cada POST trae uno o varios mensajes y se contesta con JSON, sin sesión ni
 * stream SSE. Alcanza para herramientas que contestan en el acto. Puro (las
 * herramientas llegan por `McpToolHost`), así se testea sin servidor.
 */

/** Versiones del protocolo que entendemos, de la más nueva a la más vieja. */
export const MCP_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export const MCP_SERVER_INFO = { name: "andes", title: "Andes — MDZ Rent a Car", version: "1.0.0" };

const INSTRUCTIONS =
  "Datos de Andes (MDZ Rent a Car, Mendoza): reservas de autos, Caja (movimientos, saldos, cuentas, garantías, rendimientos de fondos), " +
  "flota y disponibilidad por fechas, alertas del día, estadías de Habitaciones, tareas del equipo, Reportes y los precios en USD de la web (get_usd_pricing). " +
  "Fechas de entrada YYYY-MM-DD en hora de Mendoza (America/Argentina/Mendoza); las de salida vienen en ISO (UTC) y en hora local. " +
  "Montos en la moneda indicada: pesos (ars) y dólares (usd) nunca se suman entre sí. " +
  "Si el token tiene permiso de escritura, create_cash_movement carga ingresos y egresos de Caja, update_cash_movement corrige su fecha, categoría o detalle, " +
  "create_fund_yield carga rendimientos de fondos o de cuentas que rinden sobre el saldo (no son ingresos) y delete_cash_movement / delete_fund_yield borran lo que cargó ese mismo token: " +
  "confirmá con el usuario antes de cargar, editar o borrar. " +
  "Con permiso de precios, set_usd_model_prices, set_high_season_months, add_long_weekend, remove_long_weekend y set_pricing_dollar editan los precios en USD (no cambian la web) " +
  "y publish_usd_prices_to_web los publica en VikRentCar reemplazando todas sus temporadas: antes de publicar, mostrale al usuario qué se mandaría y pedile confirmación.";

export type McpToolListing = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** false = escribe en Andes (v167): el cliente puede pedir confirmación antes de usarla. */
  readOnly: boolean;
  /** true = borra algo (v168). */
  destructive?: boolean;
};

export type McpToolHost = {
  list(): McpToolListing[];
  /** null = la herramienta no existe. */
  call(name: string, args: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: string } | null>;
};

type JsonRpcId = string | number | null;
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

export const JSONRPC_PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;

export function jsonRpcError(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string" && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : MCP_PROTOCOL_VERSIONS[0];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

async function handleMessage(msg: unknown, host: McpToolHost): Promise<JsonRpcResponse | null> {
  if (!isRecord(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    const id = isRecord(msg) && (typeof msg.id === "string" || typeof msg.id === "number") ? msg.id : null;
    return jsonRpcError(id, INVALID_REQUEST, "Mensaje JSON-RPC inválido");
  }
  // Sin `id` es una notificación (initialized, cancelled…): no lleva respuesta.
  if (!("id" in msg) || msg.id === undefined) return null;
  const id = msg.id as JsonRpcId;
  const params = isRecord(msg.params) ? msg.params : {};

  switch (msg.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiateProtocolVersion(params.protocolVersion),
          capabilities: { tools: { listChanged: false } },
          serverInfo: MCP_SERVER_INFO,
          instructions: INSTRUCTIONS,
        },
      };
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: host.list().map(({ readOnly, destructive, ...t }) => ({
            ...t,
            annotations: {
              title: t.title,
              readOnlyHint: readOnly,
              destructiveHint: !readOnly && !!destructive,
              idempotentHint: readOnly,
              openWorldHint: false,
            },
          })),
        },
      };
    case "tools/call": {
      if (typeof params.name !== "string") return jsonRpcError(id, INVALID_PARAMS, "Falta el nombre de la herramienta");
      const outcome = await host.call(params.name, params.arguments ?? {});
      if (outcome === null) return jsonRpcError(id, INVALID_PARAMS, `Herramienta desconocida: ${params.name}`);
      if (!outcome.ok) {
        return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: outcome.error }], isError: true } };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(outcome.data) }],
          ...(isRecord(outcome.data) ? { structuredContent: outcome.data } : {}),
          isError: false,
        },
      };
    }
    default:
      return jsonRpcError(id, METHOD_NOT_FOUND, `Método no soportado: ${msg.method}`);
  }
}

/**
 * Procesa el cuerpo ya parseado de un POST: un mensaje o un lote. Devuelve
 * null si eran solo notificaciones (el route contesta 202 sin cuerpo).
 */
export async function handleMcpPayload(
  payload: unknown,
  host: McpToolHost,
): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  if (Array.isArray(payload)) {
    if (payload.length === 0) return jsonRpcError(null, INVALID_REQUEST, "Lote vacío");
    const responses: JsonRpcResponse[] = [];
    for (const msg of payload) {
      const r = await handleMessage(msg, host);
      if (r) responses.push(r);
    }
    return responses.length ? responses : null;
  }
  return handleMessage(payload, host);
}
