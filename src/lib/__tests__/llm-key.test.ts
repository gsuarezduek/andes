import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { findUnique, decrypt } = vi.hoisted(() => ({ findUnique: vi.fn(), decrypt: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { llmSettings: { findUnique } } }));
vi.mock("@/lib/encryption", () => ({ decrypt }));

import { clearLlmKeyCache, getLlmKeyStatus, hasLlmKey } from "@/lib/llm-key";

describe("llm-key", () => {
  const originalEnv = process.env.ANTHROPIC_API_KEY;
  beforeEach(() => {
    clearLlmKeyCache();
    findUnique.mockReset();
    decrypt.mockReset();
    delete process.env.ANTHROPIC_API_KEY;
  });
  afterEach(() => {
    if (originalEnv === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = originalEnv;
  });

  it("sin clave en Configuración ni en Railway, no hay IA", async () => {
    findUnique.mockResolvedValue(null);
    expect(await hasLlmKey()).toBe(false);
    expect((await getLlmKeyStatus()).source).toBeNull();
  });

  it("la de Configuración manda sobre la de Railway", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-env-1111";
    findUnique.mockResolvedValue({ apiKeyEnc: "enc", apiKeyLast4: "2222", updatedAt: new Date(), updatedByName: "Dueño" });
    decrypt.mockReturnValue("sk-ant-db-2222");
    expect(await hasLlmKey()).toBe(true);
    expect(await getLlmKeyStatus()).toMatchObject({ source: "settings", last4: "2222", hasEnvKey: true });
  });

  it("sin clave guardada usa la de Railway", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-env-1111";
    findUnique.mockResolvedValue({ apiKeyEnc: null, apiKeyLast4: null, updatedAt: new Date(), updatedByName: null });
    expect(await hasLlmKey()).toBe(true);
    expect(await getLlmKeyStatus()).toMatchObject({ source: "env", last4: "1111" });
  });

  it("si la guardada no se puede descifrar, cae a la de Railway", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-env-1111";
    findUnique.mockResolvedValue({ apiKeyEnc: "enc" });
    decrypt.mockImplementation(() => {
      throw new Error("bad key");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await hasLlmKey()).toBe(true);
  });

  it("cachea la lectura hasta que se borra el caché", async () => {
    findUnique.mockResolvedValue(null);
    expect(await hasLlmKey()).toBe(false);
    process.env.ANTHROPIC_API_KEY = "sk-ant-env-1111";
    expect(await hasLlmKey()).toBe(false);
    clearLlmKeyCache();
    expect(await hasLlmKey()).toBe(true);
  });
});
