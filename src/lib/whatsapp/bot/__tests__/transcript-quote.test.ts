import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { toTranscript } from "@/lib/whatsapp/bot/context";

describe("toTranscript con citas (v240)", () => {
  it("le dice a la IA qué mensaje citó el cliente", () => {
    const transcript = toTranscript([
      { direction: "out", body: "El Cronos sale $50.000 por día", waMessageId: "wamid.OUT" },
      { direction: "in", body: "ese me sirve", waMessageId: "wamid.IN", replyToWaId: "wamid.OUT" },
    ]);
    expect(transcript[1]).toEqual({
      role: "user",
      content: "[Responde a nuestro mensaje: «El Cronos sale $50.000 por día»]\nese me sirve",
    });
  });

  it("sin el citado en la charla, el turno queda igual", () => {
    const transcript = toTranscript([{ direction: "in", body: "ese", waMessageId: "wamid.IN", replyToWaId: "wamid.VIEJO" }]);
    expect(transcript).toEqual([{ role: "user", content: "ese" }]);
  });
});
