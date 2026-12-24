import { describe, it, expect, vi, beforeEach } from "vitest";

const createMock = vi.fn();
vi.mock("@/lib/competitor-prices/llm", () => ({
  client: () => ({ messages: { create: createMock } }),
}));

import { generateBotReply, type BotTools } from "@/lib/whatsapp/bot/reply";

const baseConfig = { prompt: "Sos el bot.", blockedWords: [] as string[], escalationWords: [] as string[], examples: [] };

function makeTools(): BotTools {
  return { checkAvailability: vi.fn(), getMyReservations: vi.fn() };
}

function textOnly(text: string) {
  return { content: [{ type: "text", text }] };
}
function toolUse(name: string, input: unknown, id = "tool1") {
  return { content: [{ type: "tool_use", id, name, input }] };
}

beforeEach(() => {
  createMock.mockReset();
});

describe("generateBotReply", () => {
  // Regresión: con tool_choice "auto" y "respond" en la misma lista que las
  // tools de datos, el modelo podía resolver con texto plano sin llamar
  // ninguna tool — el bot escalaba SIEMPRE (bug real de producción). La fase
  // de consulta nunca debe ofrecer "respond"; la respuesta final se genera
  // en una llamada aparte, forzada.
  it("responde aunque el modelo no pida ninguna tool de datos en la fase de consulta", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("no hace falta consultar nada"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "¡Hola! ¿En qué te ayudo?", escalate: false }));

    const result = await generateBotReply({
      config: baseConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(result).toMatchObject({
      reply: "¡Hola! ¿En qué te ayudo?",
      escalate: false,
      escalateReason: null,
      escalateTrigger: null,
      outcome: "none",
    });
    expect(createMock).toHaveBeenCalledTimes(2);
    const gatherCallTools = createMock.mock.calls[0][0].tools.map((t: { name: string }) => t.name);
    expect(gatherCallTools).not.toContain("respond");
    const finalCallTools = createMock.mock.calls[1][0].tools.map((t: { name: string }) => t.name);
    expect(finalCallTools).toEqual(["respond"]);
  });

  it("consulta check_availability antes de responder, cuando el modelo lo pide", async () => {
    const tools = makeTools();
    vi.mocked(tools.checkAvailability).mockResolvedValue({
      ok: true,
      available: [
        {
          label: "Fiat Cronos",
          gearbox: "Manual",
          type: null,
          quote: {
            listTotal: 160000,
            days: 2,
            extraHours: 0,
            extraHoursCost: 0,
            includedKm: 400,
            listPricePerDay: 80000,
            longRentalDiscount: null,
            prices: [{ paymentMethods: "con cualquier medio de pago", total: 160000, pricePerDay: 80000, paymentDiscountPercent: null }],
          },
        },
      ],
      truncated: false,
      quoteAssumptions: "supuestos",
      paymentDiscounts: [],
      longRentalDiscounts: null,
      priceConfirmed: true,
      pickup_slot: null,
    });

    createMock
      .mockResolvedValueOnce(toolUse("check_availability", { startDate: "2026-09-10", endDate: "2026-09-12" }))
      .mockResolvedValueOnce(textOnly("ya tengo lo que necesito"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "Tenemos el Cronos libre esas fechas.", escalate: false }));

    const result = await generateBotReply({
      config: baseConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "¿Tienen algo libre del 10 al 12 de septiembre?" }],
      tools,
    });

    expect(result.reply).toBe("Tenemos el Cronos libre esas fechas.");
    expect(result.escalate).toBe(false);
    expect(tools.checkAvailability).toHaveBeenCalledWith({ startDate: "2026-09-10", endDate: "2026-09-12" });
    expect(createMock).toHaveBeenCalledTimes(3);
  });

  it("escala cuando el modelo marca escalate=true en la respuesta final", async () => {
    createMock.mockResolvedValueOnce(textOnly("nada que consultar")).mockResolvedValueOnce(
      toolUse("respond", { reply: "", escalate: true, escalateReason: "Pidió hablar con una persona." }),
    );

    const result = await generateBotReply({
      config: baseConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Quiero hablar con alguien" }],
      tools: makeTools(),
    });

    expect(result.escalate).toBe(true);
    expect(result.escalateTrigger).toBe("confidence");
    expect(result.escalateReason).toBe("Pidió hablar con una persona.");
    expect(result.outcome).toBe("none");
  });

  it("propaga el outcome que devuelve el modelo (client_accepted/awaiting_client)", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("nada que consultar"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "Perfecto, ya te armamos la reserva.", escalate: false, outcome: "client_accepted" }));

    const result = await generateBotReply({
      config: baseConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Dale, confirmo el Sandero" }],
      tools: makeTools(),
    });

    expect(result.outcome).toBe("client_accepted");
  });

  it("con Haiku 4.5 (default) no manda effort ni salida estructurada", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("nada que consultar"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "Hola", escalate: false }));

    await generateBotReply({
      config: baseConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    for (const [params] of createMock.mock.calls) {
      expect(params.model).toBe("claude-haiku-4-5-20251001");
      expect(params.output_config).toBeUndefined();
      expect(params.max_tokens).toBe(1024);
    }
  });
});

describe("generateBotReply con un modelo 5.x (salida estructurada)", () => {
  const sonnetConfig = { ...baseConfig, model: "claude-sonnet-5-5" };
  const jsonReply = (value: object) => ({
    stop_reason: "end_turn",
    // Los 5.x pueden devolver un bloque thinking antes del texto.
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text: JSON.stringify(value) },
    ],
  });

  it("sin datos que consultar responde en una sola llamada, con JSON y las tools de datos (v260)", async () => {
    createMock.mockResolvedValueOnce(jsonReply({ reply: "¡Hola!", escalate: false, escalateReason: "", outcome: "none" }));

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(result).toMatchObject({ reply: "¡Hola!", escalate: false, escalateReason: null, escalateTrigger: null, outcome: "none" });
    expect(createMock).toHaveBeenCalledTimes(1);
    const [only] = createMock.mock.calls[0];
    expect(only.model).toBe("claude-sonnet-5-5");
    expect(only.tool_choice).toEqual({ type: "auto" });
    expect(only.tools.map((t: { name: string }) => t.name)).toEqual(["check_availability", "get_my_reservations"]);
    expect(only.output_config.effort).toBe("medium");
    expect(only.output_config.format.type).toBe("json_schema");
    // Caché: el prompt fijo a 1 hora, el resto con el automático de 5 minutos.
    expect(only.system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(only.system[1].cache_control).toBeUndefined();
    expect(only.cache_control).toEqual({ type: "ephemeral" });
  });

  it("si el JSON no vino completo, pide la respuesta aparte, sin forzar ninguna tool", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("nada que consultar"))
      .mockResolvedValueOnce(jsonReply({ reply: "¡Hola!", escalate: false, escalateReason: "", outcome: "none" }));

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(result).toMatchObject({ reply: "¡Hola!", escalate: false, outcome: "none" });
    const [gather, final] = createMock.mock.calls.map((c) => c[0]);
    expect(gather.output_config.format.type).toBe("json_schema");
    expect(final.tool_choice).toEqual({ type: "none" });
    expect(final.tools.map((t: { name: string }) => t.name)).toEqual(gather.tools.map((t: { name: string }) => t.name));
    expect(final.output_config.effort).toBe("medium");
    expect(final.output_config.format.type).toBe("json_schema");
    expect(final.system[0].text).not.toContain('llamando a "respond"');
  });

  it("devuelve el turno con tool_use completo (thinking incluido) antes de la respuesta final", async () => {
    const tools = makeTools();
    vi.mocked(tools.getMyReservations).mockResolvedValue([]);
    const toolTurn = {
      stop_reason: "tool_use",
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "tool_use", id: "t1", name: "get_my_reservations", input: {} },
      ],
    };
    createMock
      .mockResolvedValueOnce(toolTurn)
      .mockResolvedValueOnce(jsonReply({ reply: "No encuentro reservas.", escalate: false, escalateReason: "", outcome: "none" }));

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "¿Y mi reserva?" }],
      tools,
    });

    expect(result.reply).toBe("No encuentro reservas.");
    expect(createMock).toHaveBeenCalledTimes(2);
    const finalMessages = createMock.mock.calls[1][0].messages;
    expect(finalMessages[1]).toEqual({ role: "assistant", content: toolTurn.content });
    expect(finalMessages[2].content[0]).toMatchObject({ type: "tool_result", tool_use_id: "t1" });
  });

  it("si la API rechazara el JSON junto con las tools, sigue como antes (respuesta aparte)", async () => {
    const Anthropic = (await import("@anthropic-ai/sdk")).default;
    const rejected = new Anthropic.BadRequestError(400, { type: "error" }, "format not supported", new Headers());
    vi.spyOn(console, "error").mockImplementation(() => {});
    createMock
      .mockRejectedValueOnce(rejected)
      .mockResolvedValueOnce(textOnly("nada que consultar"))
      .mockResolvedValueOnce(jsonReply({ reply: "¡Hola!", escalate: false, escalateReason: "", outcome: "none" }));

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(result.reply).toBe("¡Hola!");
    const [first, retry, final] = createMock.mock.calls.map((c) => c[0]);
    expect(first.output_config.format).toBeDefined();
    expect(retry.output_config).toEqual({ effort: "medium" });
    expect(final.tool_choice).toEqual({ type: "none" });
  });

  it("deriva a una persona si el modelo se niega a responder", async () => {
    createMock.mockResolvedValueOnce({ stop_reason: "refusal", content: [] });

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(result.escalate).toBe(true);
    expect(result.escalateTrigger).toBe("confidence");
    expect(createMock).toHaveBeenCalledTimes(1);
  });

  it("un modelo guardado que ya no está en la lista cae a Haiku 4.5", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("nada"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "Hola", escalate: false }));

    await generateBotReply({
      config: { ...baseConfig, model: "claude-viejo" },
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Hola" }],
      tools: makeTools(),
    });

    expect(createMock.mock.calls[1][0].tool_choice).toEqual({ type: "tool", name: "respond" });
  });

  it("convierte el Markdown de la respuesta al formato de WhatsApp", async () => {
    createMock
      .mockResolvedValueOnce(textOnly("nada"))
      .mockResolvedValueOnce(jsonReply({ reply: "## Precio\nEl **Cronos** sale $ 80.000.", escalate: false, escalateReason: "", outcome: "none" }));

    const result = await generateBotReply({
      config: sonnetConfig,
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "Precio del Cronos" }],
      tools: makeTools(),
    });

    expect(result.reply).toBe("Precio\nEl *Cronos* sale $ 80.000.");
  });
});

describe("generateBotReply — ejemplos y tokens (v171)", () => {
  const examples = [
    { question: "¿Hacen descuentos?", answer: "Por transferencia, 5 %." },
    { question: "¿Cuánto cobran las horas extra?", answer: "Cada hora extra se cobra aparte." },
    { question: "¿Puedo cruzar a Chile?", answer: "Con permiso." },
    { question: "¿Cómo hago una reserva?", answer: "Por la web." },
    { question: "¿Tienen silla para bebé?", answer: "Sí." },
    { question: "¿Entregan en el aeropuerto?", answer: "Sí." },
    { question: "¿Qué necesito para alquilar?", answer: "Licencia y DNI." },
    { question: "¿Hay kilometraje libre?", answer: "Sí." },
  ];
  const run = (examplesMode?: "relevant" | "all") =>
    generateBotReply({
      config: { ...baseConfig, examples },
      knowledgeBlock: null,
      contextLine: "contexto",
      transcript: [{ role: "user", content: "¿Cuánto sale la hora extra si devuelvo tarde?" }],
      tools: makeTools(),
      examplesMode,
    });

  it("manda solo los 6 más parecidos, fuera del bloque cacheado", async () => {
    createMock
      .mockResolvedValueOnce({ ...textOnly("listo"), usage: { input_tokens: 100, cache_read_input_tokens: 900, output_tokens: 5 } })
      .mockResolvedValueOnce({
        ...toolUse("respond", { reply: "Se cobra aparte.", escalate: false }),
        usage: { input_tokens: 120, cache_read_input_tokens: 900, output_tokens: 20 },
      });

    const result = await run();

    const system = createMock.mock.calls[0][0].system;
    expect(system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(createMock.mock.calls[0][0].cache_control).toEqual({ type: "ephemeral" });
    expect(system[0].text).not.toContain("Ejemplos de cómo responder");
    expect(system[1].text).toContain("¿Cuánto cobran las horas extra?");
    expect(result.examplesUsed).toHaveLength(6);
    expect(result.examplesUsed).toContain("¿Cuánto cobran las horas extra?");
    expect(result.usage).toEqual({ calls: 2, inputTokens: 220, cacheReadTokens: 1800, cacheWriteTokens: 0, outputTokens: 25, cacheWrite1hTokens: 0 });
  });

  it('"all" manda todos dentro del bloque cacheado, como antes', async () => {
    createMock
      .mockResolvedValueOnce(textOnly("listo"))
      .mockResolvedValueOnce(toolUse("respond", { reply: "Ok.", escalate: false }));

    const result = await run("all");

    const system = createMock.mock.calls[0][0].system;
    expect(system[0].text).toContain("¿Hay kilometraje libre?");
    expect(system[1].text).toBe("contexto");
    expect(result.examplesUsed).toHaveLength(8);
  });

  describe("create_booking_link (v172)", () => {
    const input = {
      vehicle: "Renault Logan",
      pickupDate: "2027-01-15",
      pickupTime: "10:00",
      returnDate: "2027-01-18",
      returnTime: "10:00",
    };

    it("no ofrece la herramienta si no viene en las tools (borradores)", async () => {
      createMock
        .mockResolvedValueOnce(textOnly("nada"))
        .mockResolvedValueOnce(toolUse("respond", { reply: "Hola", escalate: false }));
      await generateBotReply({ config: baseConfig, knowledgeBlock: null, contextLine: "c", transcript: [{ role: "user", content: "Hola" }], tools: makeTools() });
      const names = createMock.mock.calls[0][0].tools.map((t: { name: string }) => t.name);
      expect(names).not.toContain("create_booking_link");
      expect(JSON.stringify(createMock.mock.calls[0][0].system)).not.toContain("create_booking_link");
    });

    it("la ofrece, la ejecuta y le pasa el resultado al modelo", async () => {
      const createBookingLink = vi.fn().mockResolvedValue({ ok: true, url: "https://andes.test/r/abc", expiresAt: "10:30" });
      const tools: BotTools = { ...makeTools(), createBookingLink };
      createMock
        .mockResolvedValueOnce(toolUse("create_booking_link", input))
        .mockResolvedValueOnce(textOnly("listo"))
        .mockResolvedValueOnce(toolUse("respond", { reply: "Te dejo el link: https://andes.test/r/abc", escalate: false }));
      const result = await generateBotReply({
        config: baseConfig,
        knowledgeBlock: null,
        contextLine: "c",
        transcript: [{ role: "user", content: "Quiero el Logan" }],
        tools,
        bookingLinkMinutes: 30,
      });
      const names = createMock.mock.calls[0][0].tools.map((t: { name: string }) => t.name);
      expect(names).toContain("create_booking_link");
      expect(JSON.stringify(createMock.mock.calls[0][0].system)).toContain("30 minutos");
      expect(createBookingLink).toHaveBeenCalledWith(expect.objectContaining(input));
      expect(JSON.stringify(createMock.mock.calls[1][0].messages)).toContain("https://andes.test/r/abc");
      expect(result.reply).toContain("https://andes.test/r/abc");
    });
  });
});

describe("generateBotReply — registro del consumo (v233)", () => {
  const input = () => ({
    config: { ...baseConfig, model: "claude-sonnet-5-5" },
    knowledgeBlock: null,
    contextLine: "contexto",
    transcript: [{ role: "user" as const, content: "Hola" }],
    tools: makeTools(),
  });

  it("registra una vez el total de la respuesta, con el modelo elegido", async () => {
    createMock
      .mockResolvedValueOnce({
        ...textOnly("listo"),
        usage: { input_tokens: 100, cache_creation_input_tokens: 50, cache_creation: { ephemeral_1h_input_tokens: 40 }, output_tokens: 5 },
      })
      .mockResolvedValueOnce({
        stop_reason: "end_turn",
        content: [{ type: "text", text: JSON.stringify({ reply: "Hola!", escalate: false, escalateReason: "", outcome: "none" }) }],
        usage: { input_tokens: 10, output_tokens: 20 },
      });
    const recordUsage = vi.fn().mockResolvedValue(undefined);

    await generateBotReply({ ...input(), recordUsage });

    expect(recordUsage).toHaveBeenCalledTimes(1);
    expect(recordUsage).toHaveBeenCalledWith("claude-sonnet-5-5", {
      calls: 2,
      inputTokens: 110,
      cacheReadTokens: 0,
      cacheWriteTokens: 50,
      outputTokens: 25,
      cacheWrite1hTokens: 40,
    });
  });

  it("también registra cuando el modelo se niega", async () => {
    createMock.mockResolvedValueOnce({ stop_reason: "refusal", content: [], usage: { input_tokens: 30, output_tokens: 0 } });
    const recordUsage = vi.fn().mockResolvedValue(undefined);

    const result = await generateBotReply({ ...input(), recordUsage });

    expect(result.escalate).toBe(true);
    expect(recordUsage).toHaveBeenCalledWith("claude-sonnet-5-5", expect.objectContaining({ calls: 1, inputTokens: 30 }));
  });

  it("no registra nada si la API falla antes de responder", async () => {
    createMock.mockRejectedValueOnce(new Error("529 overloaded"));
    const recordUsage = vi.fn();

    await expect(generateBotReply({ ...input(), recordUsage })).rejects.toThrow("529");
    expect(recordUsage).not.toHaveBeenCalled();
  });
});
