import { describe, expect, it } from "vitest";
import { handleMcpPayload, negotiateProtocolVersion, type McpToolHost } from "@/lib/api/mcp-protocol";

const host: McpToolHost = {
  list: () => [
    { name: "echo", title: "Echo", description: "Devuelve lo que recibe", inputSchema: { type: "object" }, readOnly: true },
    { name: "save", title: "Save", description: "Guarda algo", inputSchema: { type: "object" }, readOnly: false },
    { name: "drop", title: "Drop", description: "Borra algo", inputSchema: { type: "object" }, readOnly: false, destructive: true },
  ],
  async call(name, args) {
    if (name !== "echo") return null;
    const a = args as { fail?: boolean };
    return a.fail ? { ok: false, error: "falló a propósito" } : { ok: true, data: { got: args } };
  },
};

describe("negotiateProtocolVersion", () => {
  it("usa la del cliente si la entiende; si no, la más nueva", () => {
    expect(negotiateProtocolVersion("2025-03-26")).toBe("2025-03-26");
    expect(negotiateProtocolVersion("1999-01-01")).toBe("2025-11-25");
    expect(negotiateProtocolVersion(undefined)).toBe("2025-11-25");
  });
});

describe("handleMcpPayload", () => {
  it("initialize declara herramientas y la versión negociada", async () => {
    const r = await handleMcpPayload(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
      host,
    );
    expect(r).toMatchObject({ id: 1, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "andes" } } });
  });

  it("una notificación no lleva respuesta", async () => {
    expect(await handleMcpPayload({ jsonrpc: "2.0", method: "notifications/initialized" }, host)).toBeNull();
  });

  it("tools/list marca cuáles son de solo lectura y cuáles escriben", async () => {
    const r = (await handleMcpPayload({ jsonrpc: "2.0", id: "a", method: "tools/list" }, host)) as {
      result: { tools: Record<string, unknown>[] };
    };
    expect(r.result.tools[0]).toMatchObject({ name: "echo", annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true } });
    expect(r.result.tools[1]).toMatchObject({ name: "save", annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false } });
    expect(r.result.tools[2]).toMatchObject({ name: "drop", annotations: { readOnlyHint: false, destructiveHint: true } });
    // `readOnly` y `destructive` son internos: no viajan en la respuesta.
    expect(r.result.tools[1]).not.toHaveProperty("readOnly");
    expect(r.result.tools[2]).not.toHaveProperty("destructive");
  });

  it("tools/call devuelve texto + structuredContent, o isError", async () => {
    const ok = await handleMcpPayload(
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { x: 1 } } },
      host,
    );
    expect(ok).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: { content: [{ type: "text", text: '{"got":{"x":1}}' }], structuredContent: { got: { x: 1 } }, isError: false },
    });
    const bad = await handleMcpPayload(
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "echo", arguments: { fail: true } } },
      host,
    );
    expect(bad).toMatchObject({ result: { isError: true, content: [{ text: "falló a propósito" }] } });
  });

  it("herramienta o método desconocidos y mensajes inválidos dan error JSON-RPC", async () => {
    expect(
      await handleMcpPayload({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope" } }, host),
    ).toMatchObject({ error: { code: -32602 } });
    expect(await handleMcpPayload({ jsonrpc: "2.0", id: 5, method: "resources/list" }, host)).toMatchObject({
      error: { code: -32601 },
    });
    expect(await handleMcpPayload({ id: 6, method: "ping" }, host)).toMatchObject({ id: 6, error: { code: -32600 } });
  });

  it("procesa lotes y omite las notificaciones", async () => {
    const r = await handleMcpPayload(
      [
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 7, method: "ping" },
      ],
      host,
    );
    expect(r).toEqual([{ jsonrpc: "2.0", id: 7, result: {} }]);
  });
});
