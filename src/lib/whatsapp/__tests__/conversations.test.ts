import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    whatsAppConversation: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    whatsAppBotConfig: { findUnique: vi.fn() },
    whatsAppInquiry: { findMany: vi.fn().mockResolvedValue([]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
    rental: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  needsReply,
  conversationState,
  autoLinkRentalIfUnambiguous,
  listConversations,
  setConversationRental,
  setConfirmed,
  setTransferred,
  bulkUpdateConversations,
  closeInactiveConversations,
  autoCloseInactiveConversations,
} from "@/lib/whatsapp/conversations";
import { awaitsClient, owesReply } from "@/lib/whatsapp/triage";
import { isFollowUpStale } from "@/lib/whatsapp/follow-up";

const d = (s: string) => new Date(s);

describe("needsReply", () => {
  it("sin ningún mensaje entrante, nunca está pendiente", () => {
    expect(needsReply({ lastInboundAt: null, lastOutboundAt: null, lastReadAt: null })).toBe(false);
  });

  it("hay un entrante y nunca se respondió ni se vio: pendiente", () => {
    expect(needsReply({ lastInboundAt: d("2026-09-06T10:00:00Z"), lastOutboundAt: null, lastReadAt: null })).toBe(
      true,
    );
  });

  it("se respondió después del último entrante (desde Andes, el bot, o la app): ya no está pendiente", () => {
    expect(
      needsReply({
        lastInboundAt: d("2026-09-06T10:00:00Z"),
        lastOutboundAt: d("2026-09-06T10:05:00Z"),
        lastReadAt: null,
      }),
    ).toBe(false);
  });

  it("se vio en Andes después del último entrante, aunque nadie contestó todavía: ya no está pendiente", () => {
    expect(
      needsReply({
        lastInboundAt: d("2026-09-06T10:00:00Z"),
        lastOutboundAt: null,
        lastReadAt: d("2026-09-06T10:01:00Z"),
      }),
    ).toBe(false);
  });

  it("se vio o se respondió, pero ANTES de un entrante nuevo: vuelve a estar pendiente", () => {
    expect(
      needsReply({
        lastInboundAt: d("2026-09-06T12:00:00Z"),
        lastOutboundAt: d("2026-09-06T10:05:00Z"),
        lastReadAt: d("2026-09-06T10:01:00Z"),
      }),
    ).toBe(true);
  });
});

describe("conversationState", () => {
  const base = {
    rentalId: null as string | null,
    pendingConfirmationAt: null as Date | null,
    followUpAt: null as Date | null,
    confirmedAt: null as Date | null,
    transferredAt: null as Date | null,
    lastInboundAt: null as Date | null,
    lastOutboundAt: null as Date | null,
    lastReadAt: null as Date | null,
  };

  it("sin nada marcado, es 'read'", () => {
    expect(conversationState(base)).toBe("read");
  });

  it("con pendingConfirmationAt y sin reserva vinculada, es 'confirm'", () => {
    expect(conversationState({ ...base, pendingConfirmationAt: d("2026-09-06T10:00:00Z") })).toBe("confirm");
  });

  it("'confirm' se resuelve solo al vincular una reserva", () => {
    expect(conversationState({ ...base, pendingConfirmationAt: d("2026-09-06T10:00:00Z"), rentalId: "r1" })).toBe(
      "read",
    );
  });

  it("con followUpAt y el cliente no volvió a escribir, es 'followup'", () => {
    expect(conversationState({ ...base, followUpAt: d("2026-09-06T10:00:00Z") })).toBe("followup");
  });

  it("'followup' se resuelve solo apenas el cliente vuelve a escribir", () => {
    // El nuevo entrante también deja la conversación al día (respondida/vista)
    // para aislar la lógica de followup de la de needsReply, que gana prioridad.
    expect(
      conversationState({
        ...base,
        followUpAt: d("2026-09-06T10:00:00Z"),
        lastInboundAt: d("2026-09-06T11:00:00Z"),
        lastReadAt: d("2026-09-06T11:05:00Z"),
      }),
    ).toBe("read");
  });

  it("un entrante ANTERIOR a followUpAt no lo resuelve (era el mensaje que motivó la cotización)", () => {
    // El bot respondió (seteando followUpAt) después de ese entrante, así que
    // ya está contestado — needsReply no debe interferir con la lectura de followup.
    expect(
      conversationState({
        ...base,
        followUpAt: d("2026-09-06T10:00:00Z"),
        lastInboundAt: d("2026-09-06T09:00:00Z"),
        lastOutboundAt: d("2026-09-06T10:00:01Z"),
      }),
    ).toBe("followup");
  });

  it("'followup' también se resuelve al vincular una reserva", () => {
    expect(conversationState({ ...base, followUpAt: d("2026-09-06T10:00:00Z"), rentalId: "r1" })).toBe("read");
  });

  it("prioridad: 'confirm' gana sobre 'unread'", () => {
    expect(
      conversationState({
        ...base,
        pendingConfirmationAt: d("2026-09-06T10:00:00Z"),
        lastInboundAt: d("2026-09-06T11:00:00Z"),
      }),
    ).toBe("confirm");
  });

  it("con confirmedAt marcado a mano, es 'confirmed'", () => {
    expect(conversationState({ ...base, confirmedAt: d("2026-09-06T10:00:00Z") })).toBe("confirmed");
  });

  it("'confirmed' gana sobre 'followup'", () => {
    expect(
      conversationState({
        ...base,
        confirmedAt: d("2026-09-06T10:00:00Z"),
        followUpAt: d("2026-09-06T09:00:00Z"),
      }),
    ).toBe("confirmed");
  });

  it("'unread' sigue ganando sobre 'confirmed' — un mensaje nuevo importa igual", () => {
    expect(
      conversationState({
        ...base,
        confirmedAt: d("2026-09-06T10:00:00Z"),
        lastInboundAt: d("2026-09-06T11:00:00Z"),
      }),
    ).toBe("unread");
  });

  it("con transferredAt y sin salida posterior, es 'transfer'", () => {
    expect(conversationState({ ...base, transferredAt: d("2026-09-06T10:00:00Z") })).toBe("transfer");
  });

  it("el propio mensaje de handoff (salida ANTES de transferredAt) no lo resuelve", () => {
    expect(
      conversationState({
        ...base,
        transferredAt: d("2026-09-06T10:00:00Z"),
        lastOutboundAt: d("2026-09-06T09:59:59Z"),
      }),
    ).toBe("transfer");
  });

  it("'transfer' se resuelve apenas hay una salida DESPUÉS de transferredAt (humano o bot reactivado)", () => {
    expect(
      conversationState({
        ...base,
        transferredAt: d("2026-09-06T10:00:00Z"),
        lastOutboundAt: d("2026-09-06T10:00:01Z"),
      }),
    ).toBe("read");
  });

  it("'transfer' también se resuelve al vincular una reserva", () => {
    expect(conversationState({ ...base, transferredAt: d("2026-09-06T10:00:00Z"), rentalId: "r1" })).toBe("read");
  });

  it("prioridad: 'confirm' gana sobre 'transfer'", () => {
    expect(
      conversationState({
        ...base,
        pendingConfirmationAt: d("2026-09-06T10:00:00Z"),
        transferredAt: d("2026-09-06T09:00:00Z"),
      }),
    ).toBe("confirm");
  });

  it("prioridad: 'transfer' gana sobre 'unread'", () => {
    expect(
      conversationState({
        ...base,
        transferredAt: d("2026-09-06T10:00:00Z"),
        lastInboundAt: d("2026-09-06T11:00:00Z"),
      }),
    ).toBe("transfer");
  });
});

describe("isFollowUpStale", () => {
  it("sin followUpAt, nunca está vencido", () => {
    expect(isFollowUpStale(null, 3)).toBe(false);
  });

  it("con menos días de los configurados, no está vencido", () => {
    const now = d("2026-09-10T00:00:00Z");
    expect(isFollowUpStale(d("2026-09-08T00:00:00Z"), 3, now)).toBe(false);
  });

  it("con los días configurados cumplidos, está vencido", () => {
    const now = d("2026-09-11T00:00:00Z");
    expect(isFollowUpStale(d("2026-09-08T00:00:00Z"), 3, now)).toBe(true);
  });
});

describe("listConversations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ordena las fijadas primero, incluso por delante de las no leídas", async () => {
    const row = (over: Partial<Record<string, unknown>>) => ({
      id: over.id,
      pinnedAt: over.pinnedAt ?? null,
      lastInboundAt: over.lastInboundAt ?? null,
      lastOutboundAt: null,
      lastReadAt: null,
      messages: [],
    });
    prismaMock.whatsAppConversation.findMany.mockResolvedValue([
      row({ id: "unread", lastInboundAt: d("2026-09-06T10:00:00Z") }),
      row({ id: "pinned-read", pinnedAt: d("2026-09-01T00:00:00Z") }),
      row({ id: "neither" }),
    ]);

    const result = await listConversations();

    expect(result.map((c) => c.id)).toEqual(["pinned-read", "unread", "neither"]);
  });
});

describe("setConversationRental", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("al vincular, limpia 'a confirmar'/'a recuperar'/'transferido'", async () => {
    await setConversationRental("c1", "r1");
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { rentalId: "r1", pendingConfirmationAt: null, followUpAt: null, transferredAt: null },
    });
  });

  it("al desvincular, no toca los otros campos", async () => {
    await setConversationRental("c1", null);
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { rentalId: null },
    });
  });
});

describe("setConfirmed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("al marcar, limpia 'a confirmar'/'a recuperar' — mismo criterio que vincular una reserva", async () => {
    await setConfirmed("c1", true);
    const call = prismaMock.whatsAppConversation.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "c1" });
    expect(call.data.confirmedAt).toBeInstanceOf(Date);
    expect(call.data.pendingConfirmationAt).toBeNull();
    expect(call.data.followUpAt).toBeNull();
  });

  it("al descartar, solo limpia confirmedAt", async () => {
    await setConfirmed("c1", false);
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { confirmedAt: null },
    });
  });
});

describe("setTransferred", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("al marcar, setea transferredAt", async () => {
    await setTransferred("c1", true);
    const call = prismaMock.whatsAppConversation.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "c1" });
    expect(call.data.transferredAt).toBeInstanceOf(Date);
  });

  it("al descartar, lo limpia", async () => {
    await setTransferred("c1", false);
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { transferredAt: null },
    });
  });
});

describe("autoLinkRentalIfUnambiguous", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.$queryRaw.mockResolvedValue([{ id: "r2" }]);
  });
  afterEach(() => {
    prismaMock.$queryRaw.mockResolvedValue([]);
  });

  it("con una vigente y otras viejas, vincula la vigente", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null });
    prismaMock.rental.findMany.mockResolvedValue([
      { id: "vieja", status: "finished" },
      { id: "r2", status: "reserved" },
      { id: "cancelada", status: "cancelled" },
    ]);

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ rentalId: "r2" }) }),
    );
  });

  it("no hace nada si la conversación ya tiene un vínculo (elegido o quitado a mano)", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: "r1" });

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    expect(prismaMock.rental.findMany).not.toHaveBeenCalled();
    expect(prismaMock.whatsAppConversation.update).not.toHaveBeenCalled();
  });

  it("vincula sola cuando hay exactamente una reserva candidata por teléfono, y limpia 'a confirmar'/'a recuperar'", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null });
    prismaMock.rental.findMany.mockResolvedValue([{ id: "r2" }]);

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    // Reproduce el bug real reportado: una reserva ya confirmada (vinculada
    // acá) seguía mostrando el botón "A recuperar" activo porque el vínculo
    // automático escribía `rentalId` directo, sin pasar por
    // `setConversationRental` (que sí limpia estos campos).
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { rentalId: "r2", pendingConfirmationAt: null, followUpAt: null, transferredAt: null },
    });
  });

  it("no vincula si no hay ninguna candidata", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null });
    prismaMock.rental.findMany.mockResolvedValue([]);

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    expect(prismaMock.whatsAppConversation.update).not.toHaveBeenCalled();
  });

  it("no vincula si hay más de una candidata (ambiguo) — requiere elegir a mano", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null });
    prismaMock.rental.findMany.mockResolvedValue([{ id: "r2" }, { id: "r3" }]);

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    expect(prismaMock.whatsAppConversation.update).not.toHaveBeenCalled();
  });
});

describe("marcado a mano como no leído", () => {
  const base = {
    rentalId: null,
    pendingConfirmationAt: null,
    followUpAt: null,
    confirmedAt: null,
    transferredAt: null,
    lastInboundAt: d("2026-12-01T10:00:00Z"),
    lastOutboundAt: d("2026-12-01T10:05:00Z"),
    lastReadAt: d("2026-12-01T10:06:00Z"),
  };

  it("vuelve a 'unread' aunque ya esté contestado y leído", () => {
    expect(conversationState({ ...base, markedUnreadAt: d("2026-12-01T11:00:00Z") })).toBe("unread");
  });

  it("se resuelve solo al abrir el chat o al contestar después", () => {
    const markedUnreadAt = d("2026-12-01T11:00:00Z");
    expect(conversationState({ ...base, markedUnreadAt, lastReadAt: d("2026-12-01T11:01:00Z") })).toBe("read");
    expect(conversationState({ ...base, markedUnreadAt, lastOutboundAt: d("2026-12-01T11:01:00Z") })).toBe("read");
  });
});

describe("bulkUpdateConversations", () => {
  beforeEach(() => {
    prismaMock.whatsAppConversation.updateMany.mockReset().mockResolvedValue({ count: 2 });
  });

  it("marcar leído no alcanza a los que recibieron un mensaje después de lo que se veía en pantalla", async () => {
    const seen = d("2026-12-01T12:00:00Z");
    await bulkUpdateConversations(["a", "b"], "read", seen);
    expect(prismaMock.whatsAppConversation.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a", "b"] }, OR: [{ lastInboundAt: null }, { lastInboundAt: { lte: seen } }] },
      data: { lastReadAt: seen, handledAt: seen, markedUnreadAt: null, alertAt: null, alertTerm: null },
    });
  });

  it("cerrar también quita el fijado y guarda el motivo", async () => {
    await bulkUpdateConversations(["a"], "archive", new Date());
    expect(prismaMock.whatsAppConversation.updateMany.mock.calls[0][0].data).toMatchObject({
      pinnedAt: null,
      archivedReason: "manual",
    });
  });

  it("reabrir borra el motivo", async () => {
    await bulkUpdateConversations(["a"], "unarchive", new Date());
    expect(prismaMock.whatsAppConversation.updateMany.mock.calls[0][0].data).toEqual({ archivedAt: null, archivedReason: null });
  });
});

describe("owesReply / awaitsClient", () => {
  const now = d("2026-12-08T12:00:00Z");
  const base = {
    lastInboundAt: d("2026-12-07T10:00:00Z"),
    lastOutboundAt: d("2026-12-06T10:00:00Z"),
    handledAt: null,
    archivedAt: null,
  };

  it("lo último lo escribió el cliente hace menos de 30 días: le debemos respuesta", () => {
    expect(owesReply(base, now)).toBe(true);
    expect(owesReply({ ...base, lastOutboundAt: null }, now)).toBe(true);
    expect(awaitsClient(base)).toBe(false);
  });

  it("lo último es nuestro (equipo o bot): esperando al cliente, no cuenta", () => {
    const ours = { ...base, lastOutboundAt: d("2026-12-07T11:00:00Z") };
    expect(owesReply(ours, now)).toBe(false);
    expect(awaitsClient(ours)).toBe(true);
    expect(awaitsClient({ ...base, lastInboundAt: null })).toBe(true);
  });

  it("30 días o más, cerrada o marcada leída a mano: no cuenta", () => {
    const old = { ...base, lastOutboundAt: null };
    expect(owesReply({ ...old, lastInboundAt: d("2026-11-08T12:00:00Z") }, now)).toBe(false);
    expect(owesReply({ ...old, lastInboundAt: d("2026-11-08T12:00:01Z") }, now)).toBe(true);
    expect(owesReply({ ...base, archivedAt: now }, now)).toBe(false);
    expect(awaitsClient({ ...base, lastOutboundAt: now, archivedAt: now })).toBe(false);
    expect(owesReply({ ...base, handledAt: d("2026-12-07T10:30:00Z") }, now)).toBe(false);
    // Un mensaje nuevo después del "leído a mano" vuelve a contar.
    expect(owesReply({ ...base, handledAt: d("2026-12-07T09:00:00Z") }, now)).toBe(true);
  });

  it("sin mensajes de nadie no está en ninguno de los dos", () => {
    const empty = { lastInboundAt: null, lastOutboundAt: null, handledAt: null, archivedAt: null };
    expect(owesReply(empty, now)).toBe(false);
    expect(awaitsClient(empty)).toBe(false);
  });
});

describe("closeInactiveConversations", () => {
  const now = d("2026-12-08T12:00:00Z");
  beforeEach(() => {
    prismaMock.whatsAppConversation.findMany.mockReset().mockResolvedValue([
      { id: "a", phoneE164: "+5492610000001" },
      { id: "train", phoneE164: "+5492619999999" },
    ]);
    prismaMock.whatsAppConversation.updateMany.mockReset().mockResolvedValue({ count: 1 });
    prismaMock.whatsAppBotConfig.findUnique.mockReset().mockResolvedValue({
      trainingPhones: ["+54 9 261 999-9999"],
      autoCloseInactive: true,
    });
  });

  it("busca abiertas, no fijadas, no postulaciones y sin mensajes en 30 días", async () => {
    await closeInactiveConversations(now);
    const where = prismaMock.whatsAppConversation.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ archivedAt: null, pinnedAt: null });
    expect(JSON.stringify(where)).toContain('"job"');
    expect(JSON.stringify(where)).toContain(d("2026-11-08T12:00:00Z").toISOString());
  });

  it("cierra con motivo inactiva, sin tocar los teléfonos de entrenamiento", async () => {
    await closeInactiveConversations(now);
    const call = prismaMock.whatsAppConversation.updateMany.mock.calls[0][0];
    expect(call.where.id).toEqual({ in: ["a"] });
    expect(call.data).toEqual({ archivedAt: now, archivedReason: "inactive" });
  });

  it("el cron no cierra nada si el cierre automático está apagado", async () => {
    prismaMock.whatsAppBotConfig.findUnique.mockResolvedValue({ autoCloseInactive: false });
    expect(await autoCloseInactiveConversations(now)).toBe(0);
    expect(prismaMock.whatsAppConversation.updateMany).not.toHaveBeenCalled();
  });
});
