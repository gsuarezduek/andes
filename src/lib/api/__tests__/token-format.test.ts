import { describe, expect, it } from "vitest";
import { API_TOKEN_PREFIX, generateApiToken, hashApiToken, parseBearerToken } from "@/lib/api/token-format";

describe("generateApiToken", () => {
  it("genera tokens distintos con prefijo, hash SHA-256 y prefijo visible", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a.token).not.toBe(b.token);
    expect(a.token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(a.token).toHaveLength(API_TOKEN_PREFIX.length + 43);
    expect(a.hash).toBe(hashApiToken(a.token));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.token.startsWith(a.prefix)).toBe(true);
    expect(a.prefix.length).toBeLessThan(a.token.length / 3);
  });
});

describe("parseBearerToken", () => {
  const { token } = generateApiToken();
  it("acepta Bearer con un token de Andes", () => {
    expect(parseBearerToken(`Bearer ${token}`)).toBe(token);
    expect(parseBearerToken(`bearer   ${token} `)).toBe(token);
  });
  it("rechaza lo demás", () => {
    expect(parseBearerToken(null)).toBeNull();
    expect(parseBearerToken("")).toBeNull();
    expect(parseBearerToken(token)).toBeNull();
    expect(parseBearerToken("Basic abc")).toBeNull();
    expect(parseBearerToken("Bearer otro_token_que_no_es_de_andes_123456")).toBeNull();
    expect(parseBearerToken("Bearer andes_corto")).toBeNull();
  });
});
