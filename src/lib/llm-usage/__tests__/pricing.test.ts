import { describe, it, expect } from "vitest";
import { countsFromApiUsage, estimateCostUsd, formatUsd, llmFeatureLabel, llmModelLabel } from "@/lib/llm-usage/pricing";
import { isMonthKey, monthLabel, shiftMonth } from "@/lib/llm-usage/months";

const counts = (c: Partial<ReturnType<typeof countsFromApiUsage>>) => ({ ...countsFromApiUsage(null), ...c });

describe("estimateCostUsd", () => {
  it("suma cada tipo de token a su precio (Haiku 4.5)", () => {
    // 1M entrada × $1 + 1M salida × $5 + 1M caché leída × $0,10 + 1M caché escrita × $1,25
    const t = counts({ inputTokens: 1_000_000, outputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 1_000_000 });
    expect(estimateCostUsd("claude-haiku-4-5", t)).toBeCloseTo(7.35);
  });

  it("reconoce el id con fecha que devuelve la API", () => {
    expect(estimateCostUsd("claude-haiku-4-5-20251001", counts({ inputTokens: 1_000_000 }))).toBeCloseTo(1);
    expect(llmModelLabel("claude-haiku-4-5-20251001")).toBe("Claude Haiku 4.5");
  });

  it("Sonnet 5.5 y Haiku 5.5", () => {
    expect(estimateCostUsd("claude-sonnet-5-5", counts({ inputTokens: 500_000, outputTokens: 100_000 }))).toBeCloseTo(2);
    expect(estimateCostUsd("claude-haiku-5-5", counts({ inputTokens: 1_000_000, outputTokens: 1_000_000 }))).toBeCloseTo(0.6);
  });

  it("un modelo sin precio da null", () => {
    expect(estimateCostUsd("claude-desconocido-9", counts({ inputTokens: 10 }))).toBeNull();
  });
});

describe("countsFromApiUsage", () => {
  it("toma los campos del usage de la API como una llamada", () => {
    expect(
      countsFromApiUsage({ input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 100, cache_creation_input_tokens: null }),
    ).toEqual({ calls: 1, inputTokens: 10, cacheReadTokens: 100, cacheWriteTokens: 0, outputTokens: 3, cacheWrite1hTokens: 0 });
  });

  it("separa la escritura del caché de 1 hora, que cuesta el doble de la entrada", () => {
    const counts = countsFromApiUsage({
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 3_000_000,
      cache_creation: { ephemeral_1h_input_tokens: 1_000_000 },
    });
    expect(counts.cacheWrite1hTokens).toBe(1_000_000);
    // Sonnet 5.5: 2M a 5 minutos (US$ 2,50) + 1M a 1 hora (2 × US$ 2) = US$ 9.
    expect(estimateCostUsd("claude-sonnet-5-5", counts)).toBeCloseTo(9);
  });
});

describe("formato", () => {
  it("montos chicos con 4 decimales", () => {
    expect(formatUsd(0.0123)).toContain("0,0123");
    expect(formatUsd(12.5)).toContain("12,50");
  });

  it("etiqueta de una herramienta desconocida = la clave", () => {
    expect(llmFeatureLabel("whatsapp_bot")).toBe("Bot de WhatsApp");
    expect(llmFeatureLabel("otra")).toBe("otra");
  });
});

describe("meses", () => {
  it("desplaza cruzando el año", () => {
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("valida la clave y arma el nombre", () => {
    expect(isMonthKey("2026-13")).toBe(false);
    expect(isMonthKey("2026-07")).toBe(true);
    expect(monthLabel("2026-12")).toBe("Diciembre de 2026");
  });
});
