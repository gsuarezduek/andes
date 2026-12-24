import { describe, it, expect } from "vitest";
import {
  buildSecurityBlock,
  buildExamplesBlock,
  buildStaticSystemText,
  buildConditionsBlock,
  buildPoliciesBlock,
  bookingLinkInstructions,
} from "@/lib/whatsapp/bot/prompt";

describe("buildSecurityBlock", () => {
  it("devuelve null sin ninguna palabra configurada", () => {
    expect(buildSecurityBlock([], [])).toBeNull();
  });

  it("menciona las palabras bloqueadas y las de escalamiento", () => {
    const block = buildSecurityBlock(["descuento"], ["cancelar"]);
    expect(block).toContain("descuento");
    expect(block).toContain("cancelar");
  });
});

describe("buildExamplesBlock", () => {
  it("devuelve null sin ejemplos", () => {
    expect(buildExamplesBlock([])).toBeNull();
  });

  it("incluye pregunta y respuesta de cada ejemplo", () => {
    const block = buildExamplesBlock([{ question: "¿Hacen descuentos?", answer: "No hacemos descuentos." }]);
    expect(block).toContain("¿Hacen descuentos?");
    expect(block).toContain("No hacemos descuentos.");
  });
});

describe("buildConditionsBlock", () => {
  it("devuelve null sin condiciones", () => {
    expect(buildConditionsBlock(null)).toBeNull();
  });

  it("devuelve null si todos los campos están vacíos", () => {
    expect(buildConditionsBlock({ kmPerDay: null, extraKmRate: null, deductible: null, deductibleReduced: null })).toBeNull();
  });

  it("incluye los campos cargados", () => {
    const block = buildConditionsBlock({ kmPerDay: 200, extraKmRate: 500, deductible: 600000, deductibleReduced: 400000 });
    expect(block).toContain("200 km");
    expect(block).toContain("$500");
    expect(block).toContain("$600000");
    expect(block).toContain("$400000");
  });
});

describe("buildPoliciesBlock", () => {
  it("devuelve null sin políticas", () => {
    expect(buildPoliciesBlock([])).toBeNull();
  });

  it("incluye el tema y el texto de cada política", () => {
    const block = buildPoliciesBlock([{ topic: "Cruce a Chile", text: "Se permite con seguro internacional aparte." }]);
    expect(block).toContain("Cruce a Chile");
    expect(block).toContain("Se permite con seguro internacional aparte.");
  });
});

describe("buildStaticSystemText", () => {
  it("usa un prompt por defecto si viene vacío", () => {
    const text = buildStaticSystemText({ prompt: "", blockedWords: [], escalationWords: [], examples: [], knowledgeBlock: null });
    expect(text.length).toBeGreaterThan(0);
  });

  it("incluye el prompt, la base de conocimiento, las instrucciones de confianza y las de uso de tools", () => {
    const text = buildStaticSystemText({
      prompt: "Sos el bot de MDZ Rent a Car.",
      blockedWords: [],
      escalationWords: [],
      examples: [],
      knowledgeBlock: "Horario: 9 a 18hs.",
    });
    expect(text).toContain("Sos el bot de MDZ Rent a Car.");
    expect(text).toContain("Horario: 9 a 18hs.");
    expect(text).toContain("escalate=true");
    expect(text).toContain("check_availability");
    expect(text).toContain("get_my_reservations");
  });

  it("incluye las condiciones generales cuando vienen cargadas", () => {
    const text = buildStaticSystemText({
      prompt: "Sos el bot.",
      blockedWords: [],
      escalationWords: [],
      examples: [],
      knowledgeBlock: null,
      conditions: { kmPerDay: 200, extraKmRate: null, deductible: null, deductibleReduced: null },
    });
    expect(text).toContain("200 km");
  });

  it("incluye las políticas cuando vienen cargadas", () => {
    const text = buildStaticSystemText({
      prompt: "Sos el bot.",
      blockedWords: [],
      escalationWords: [],
      examples: [],
      knowledgeBlock: null,
      policies: [{ topic: "Horarios", text: "Atendemos de 8 a 20hs." }],
    });
    expect(text).toContain("Horarios");
    expect(text).toContain("Atendemos de 8 a 20hs.");
  });

  it("con salida estructurada (modelos 5.x) no menciona una tool \"respond\" que no existe", () => {
    const base = { prompt: "", blockedWords: [], escalationWords: [], examples: [], knowledgeBlock: null };
    expect(buildStaticSystemText(base)).toContain('llamando a "respond"');
    const json = buildStaticSystemText({ ...base, finalMode: "json" });
    expect(json).not.toContain('"respond"');
    expect(json).toContain('"reply"');
    expect(json).toContain("check_availability");
  });

  it("explica el turno de entrega lleno: avisar, ofrecer el próximo y dejar avanzar si insiste (v282)", () => {
    const base = { prompt: "", blockedWords: [], escalationWords: [], examples: [], knowledgeBlock: null };
    for (const text of [buildStaticSystemText(base), buildStaticSystemText({ ...base, finalMode: "json" })]) {
      expect(text).toContain('"pickup_slot"');
      expect(text).toContain('"is_full" es true');
      expect(text).toContain('"next_available_slot"');
      expect(text).toContain("nunca frena la reserva");
    }
    const link = bookingLinkInstructions(30);
    expect(link).toContain('"pickup_slot"');
    expect(link).toContain("la herramienta nunca lo frena");
  });
});
