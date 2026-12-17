import "server-only";
import { prisma } from "@/lib/prisma";
import { countsFromApiUsage, estimateCostUsd, type LlmFeature, type LlmTokenCounts } from "@/lib/llm-usage/pricing";

/**
 * Guarda el consumo de una respuesta o pedido a la IA (v233). Nunca tira:
 * un fallo al registrar no puede cortar al bot ni a quien la llamó.
 */
export async function recordLlmUsage(feature: LlmFeature, model: string, counts: LlmTokenCounts): Promise<void> {
  if (counts.calls <= 0) return;
  try {
    await prisma.llmUsage.create({
      data: {
        feature,
        model,
        calls: counts.calls,
        inputTokens: counts.inputTokens,
        cacheReadTokens: counts.cacheReadTokens,
        cacheWriteTokens: counts.cacheWriteTokens,
        outputTokens: counts.outputTokens,
        costUsd: estimateCostUsd(model, counts),
      },
    });
  } catch (err) {
    console.error("llm usage: could not record", feature, err);
  }
}

/** Atajo para un solo llamado: registra el `usage` de la respuesta de la API, con el modelo que respondió. */
export async function recordMessageUsage(
  feature: LlmFeature,
  msg: { model: string; usage?: Parameters<typeof countsFromApiUsage>[0] },
): Promise<void> {
  await recordLlmUsage(feature, msg.model, countsFromApiUsage(msg.usage));
}
