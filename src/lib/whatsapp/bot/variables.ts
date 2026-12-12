import { fillForModel, type TemplateContext } from "@/lib/whatsapp/template-vars";
import type { BotExample } from "@/lib/whatsapp/bot/example-selection";

/**
 * Variables `{{pack_km:auto}}`, `{{km_incluidos}}`… en las políticas y los
 * ejemplos del bot (v194): mismas variables y misma fuente que las plantillas
 * rápidas (`getTemplateContext`, `template-values.ts`). Se reemplazan antes de
 * armar el prompt; una sin valor no llega al modelo como marcador.
 */

type Policy = { topic: string; text: string };

export type BotVariableMiss = { key: string; reason: string; where: string };

export function fillBotTexts<P extends Policy, E extends BotExample>(
  input: { policies: P[]; examples: E[] },
  ctx: TemplateContext,
): { policies: P[]; examples: E[]; missing: BotVariableMiss[] } {
  const missing: BotVariableMiss[] = [];
  const fill = (text: string, where: string) => {
    const out = fillForModel(text, ctx);
    for (const m of out.missing) missing.push({ ...m, where });
    return out.text;
  };
  const policies = input.policies.map((p) => ({ ...p, text: fill(p.text, `política «${p.topic}»`) }));
  const examples = input.examples.map((e) => ({
    ...e,
    question: fill(e.question, `ejemplo «${e.question.slice(0, 40)}»`),
    answer: fill(e.answer, `ejemplo «${e.question.slice(0, 40)}»`),
  }));
  return { policies, examples, missing };
}

/** Deja el error en los logs (Railway): el editor ya lo muestra en rojo, esto avisa que el bot respondió sin el dato. */
export function logBotVariableMisses(missing: BotVariableMiss[], origin: string): void {
  if (missing.length === 0) return;
  const detail = missing.map((m) => `{{${m.key}}} en ${m.where} (${m.reason})`).join("; ");
  console.error(`[whatsapp-bot] ${origin}: variables sin valor, el modelo recibió «dato no disponible»: ${detail}`);
}
