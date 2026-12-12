import { describe, it, expect } from "vitest";
import { fillForModel, MISSING_VALUE_FOR_MODEL, type TemplateContext, type TemplateVariable } from "@/lib/whatsapp/template-vars";
import { fillBotTexts } from "@/lib/whatsapp/bot/variables";
import { buildStaticSystemText } from "@/lib/whatsapp/bot/prompt";

const v = (key: string, value: string | null): TemplateVariable => ({
  key,
  group: "Kilómetros",
  label: key,
  value,
  amount: null,
  kind: "money",
  hints: [],
  ...(value == null ? { missingReason: "sin cargar en Configuración → Condiciones" } : {}),
});

const ctx = (packCar: string | null): TemplateContext => ({
  priceDate: "2026-12-12",
  priceDateFromInquiry: false,
  variables: [
    v("pack_km:auto", packCar),
    v("pack_km:camioneta", "$ 35.000"),
    v("km_incluidos", "200"),
    v("km_extra", "$ 150"),
  ],
});

describe("fillForModel", () => {
  it("reemplaza las variables con el valor vigente", () => {
    const out = fillForModel("Pack: {{pack_km:auto}} autos, {{ pack_km:camioneta }} camionetas. {{km_incluidos}} km/día.", ctx("$ 25.000"));
    expect(out.text).toBe("Pack: $ 25.000 autos, $ 35.000 camionetas. 200 km/día.");
    expect(out.missing).toEqual([]);
  });

  it("el valor nuevo entra apenas cambia la configuración", () => {
    expect(fillForModel("{{pack_km:auto}}", ctx("$ 25.000")).text).toBe("$ 25.000");
    expect(fillForModel("{{pack_km:auto}}", ctx("$ 27.000")).text).toBe("$ 27.000");
  });

  it("una variable sin valor no le llega al modelo como marcador", () => {
    const out = fillForModel("Pack autos: {{pack_km:auto}}. Km extra: {{km_extra}}.", ctx(null));
    expect(out.text).toBe(`Pack autos: ${MISSING_VALUE_FOR_MODEL}. Km extra: $ 150.`);
    expect(out.text).not.toContain("{{");
    expect(out.missing).toEqual([{ key: "pack_km:auto", reason: "sin cargar en Configuración → Condiciones" }]);
  });

  it("una variable que no existe tampoco", () => {
    const out = fillForModel("{{pack_km:moto}}", ctx("$ 25.000"));
    expect(out.text).toBe(MISSING_VALUE_FOR_MODEL);
    expect(out.missing[0].reason).toBe("no existe ese dato");
  });
});

describe("fillBotTexts", () => {
  it("completa políticas y ejemplos, y dice dónde faltó un dato", () => {
    const out = fillBotTexts(
      {
        policies: [{ topic: "Kilómetros", text: "Pack de 200 km: {{pack_km:auto}} (autos) y {{pack_km:camioneta}} (camionetas)." }],
        examples: [{ question: "¿Cuánto sale el pack de km?", answer: "Sale {{pack_km:auto}} por pack en autos." }],
      },
      ctx(null),
    );
    expect(out.policies[0].text).toBe(`Pack de 200 km: ${MISSING_VALUE_FOR_MODEL} (autos) y $ 35.000 (camionetas).`);
    expect(out.examples[0].answer).toBe(`Sale ${MISSING_VALUE_FOR_MODEL} por pack en autos.`);
    expect(out.missing.map((m) => m.where)).toEqual(["política «Kilómetros»", "ejemplo «¿Cuánto sale el pack de km?»"]);
  });

  it("el prompt armado no lleva marcadores", () => {
    const filled = fillBotTexts(
      {
        policies: [{ topic: "Kilómetros", text: "Incluye {{km_incluidos}} km por día; el km extra sale {{km_extra}}." }],
        examples: [{ question: "¿Pack de km?", answer: "{{pack_km:auto}} en autos, {{pack_km:camioneta}} en camionetas." }],
      },
      ctx("$ 25.000"),
    );
    const text = buildStaticSystemText({
      prompt: "",
      blockedWords: [],
      escalationWords: [],
      examples: filled.examples,
      policies: filled.policies,
      knowledgeBlock: null,
    });
    expect(text).toContain("Incluye 200 km por día; el km extra sale $ 150.");
    expect(text).toContain("$ 25.000 en autos, $ 35.000 en camionetas.");
    expect(text).not.toContain("{{");
  });
});
