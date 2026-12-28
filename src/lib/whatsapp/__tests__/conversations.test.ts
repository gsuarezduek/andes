import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    whatsAppConversation: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    whatsAppMessage: { findMany: vi.fn().mockResolvedValue([]) },
    whatsAppBotConfig: { findUnique: vi.fn() },
    whatsAppInquiry: { findMany: vi.fn().mockResolvedValue([]), deleteMany: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([]),
    rental: { findMany: vi.fn().mockResolvedValue([]) },
  },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import {
  needsReply,
  autoLinkRentalIfUnambiguous,
  listConversations,
  withListDetails,
  type InboxRow,
  setConversationRental,
  applyAutoStatus,
  setTransferred,
  bulkUpdateConversations,
  closeInactiveConversations,
  autoCloseInactiveConversations,
  chatAlerts,
  setCategories,
} from "@/lib/whatsapp/conversations";
import { awaitsClient, isMarkedUnread, owesReply } from "@/lib/whatsapp/triage";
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

describe("withListDetails", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("pide el detalle solo de las filas que recibe, en su orden, y deja null lo que falta", async () => {
    prismaMock.whatsAppConversation.findMany.mockResolvedValue([
      { id: "a", customer: { name: "Ana" }, assignedTo: null },
      { id: "b", customer: null, assignedTo: { id: "u1", name: "Leo" } },
    ]);
    prismaMock.$queryRaw.mockResolvedValueOnce([{ id: "m1" }]);
    prismaMock.whatsAppMessage.findMany.mockResolvedValue([
      { conversationId: "a", body: "hola", viaTemplate: false, templateName: null, media: null },
    ]);

    const result = await withListDetails([{ id: "b" }, { id: "a" }] as InboxRow[]);

    expect(prismaMock.whatsAppConversation.findMany.mock.calls[0][0].where).toEqual({ id: { in: ["b", "a"] } });
    expect(result.map((c) => [c.id, c.customer?.name ?? null, c.assignedTo?.name ?? null, c.lastMessage?.body ?? null])).toEqual([
      ["b", null, "Leo", null],
      ["a", "Ana", null, "hola"],
    ]);
  });

  it("sin filas, no consulta la base", async () => {
    expect(await withListDetails([])).toEqual([]);
    expect(prismaMock.whatsAppConversation.findMany).not.toHaveBeenCalled();
  });
});

describe("setConversationRental", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue(null);
  });

  it("al vincular, saca 'transferido' y el seguimiento del bot (no el del equipo)", async () => {
    await setConversationRental("c1", "r1");
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { rentalId: "r1", transferredAt: null },
    });
    expect(prismaMock.whatsAppConversation.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", followUpByTeam: false },
      data: { followUpAt: null },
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

describe("applyAutoStatus", () => {
  const rules = { ruleQuoted: true, ruleToConfirm: true, ruleConfirmed: true, urgentHours: 12, depositPercent: null };
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.whatsAppBotConfig.findUnique.mockResolvedValue(rules);
    prismaMock.whatsAppConversation.updateMany.mockResolvedValue({ count: 1 });
  });

  it("avanza solo hacia adelante y repite el estado leído en el where", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ status: "new", statusManual: false });
    expect(await applyAutoStatus("c1", "quoted")).toBe("quoted");
    const call = prismaMock.whatsAppConversation.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "c1", status: "new" });
    expect(call.data.status).toBe("quoted");

    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ status: "to_confirm", statusManual: false });
    expect(await applyAutoStatus("c1", "quoted")).toBeNull();
  });

  it("no pisa un estado puesto a mano, salvo Confirmado desde la reserva", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ status: "new", statusManual: true });
    expect(await applyAutoStatus("c1", "to_confirm")).toBeNull();
    expect(await applyAutoStatus("c1", "confirmed", { fromRental: true })).toBe("confirmed");
  });

  it("un chat interno no tiene estado comercial: ninguna regla lo mueve", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({
      status: "new",
      statusManual: false,
      category: "team",
      categoryManual: true,
    });
    expect(await applyAutoStatus("c1", "quoted")).toBeNull();
    expect(await applyAutoStatus("c1", "confirmed", { fromRental: true })).toBeNull();
    expect(prismaMock.whatsAppConversation.updateMany).not.toHaveBeenCalled();
  });

  it("con la regla apagada no cambia nada", async () => {
    prismaMock.whatsAppBotConfig.findUnique.mockResolvedValue({ ...rules, ruleQuoted: false });
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ status: "new", statusManual: false });
    expect(await applyAutoStatus("c1", "quoted")).toBeNull();
    expect(prismaMock.whatsAppConversation.updateMany).not.toHaveBeenCalled();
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

  it("vincula sola cuando hay exactamente una reserva candidata por teléfono, y saca 'transferido'", async () => {
    prismaMock.whatsAppConversation.findUnique.mockResolvedValue({ rentalId: null });
    prismaMock.rental.findMany.mockResolvedValue([{ id: "r2" }]);

    await autoLinkRentalIfUnambiguous("c1", "+5492611234567");

    // El vínculo automático pasa por `setConversationRental` (que limpia
    // las alertas y sincroniza el estado), no escribe `rentalId` directo.
    expect(prismaMock.whatsAppConversation.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { rentalId: "r2", transferredAt: null },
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
    lastInboundAt: d("2026-12-01T10:00:00Z"),
    lastOutboundAt: d("2026-12-01T10:05:00Z"),
    lastReadAt: d("2026-12-01T10:06:00Z"),
  };

  it("vuelve a no leído aunque ya esté contestado y leído", () => {
    expect(isMarkedUnread({ ...base, markedUnreadAt: d("2026-12-01T11:00:00Z") })).toBe(true);
  });

  it("se resuelve solo al abrir el chat o al contestar después", () => {
    const markedUnreadAt = d("2026-12-01T11:00:00Z");
    expect(isMarkedUnread({ ...base, markedUnreadAt, lastReadAt: d("2026-12-01T11:01:00Z") })).toBe(false);
    expect(isMarkedUnread({ ...base, markedUnreadAt, lastOutboundAt: d("2026-12-01T11:01:00Z") })).toBe(false);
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
    category: null,
    categoryManual: false,
  };

  it("chat interno (Equipo o Proveedor elegido a mano): nunca cuenta; Proveedor puesto por la IA sí", () => {
    expect(owesReply({ ...base, category: "team" as const, categoryManual: true }, now)).toBe(false);
    expect(owesReply({ ...base, category: "vendor" as const, categoryManual: true }, now)).toBe(false);
    expect(owesReply({ ...base, category: "vendor" as const }, now)).toBe(true);
  });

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

  it("reserva vinculada Finalizada o Cancelada: no cuenta, salvo que escriba después de la devolución", () => {
    const client = { ...base, lastOutboundAt: null }; // último entrante: 07/12 10:00
    const endsAfter = d("2026-12-07T12:00:00Z");
    const endedBefore = d("2026-12-07T09:00:00Z");
    expect(owesReply({ ...client, rental: { status: "finished", endAt: endsAfter } }, now)).toBe(false);
    expect(owesReply({ ...client, rental: { status: "cancelled", endAt: endsAfter } }, now)).toBe(false);
    // Justo a la hora de la devolución todavía es de esa reserva.
    expect(owesReply({ ...client, rental: { status: "finished", endAt: client.lastInboundAt } }, now)).toBe(false);
    expect(owesReply({ ...client, rental: { status: "finished", endAt: endedBefore } }, now)).toBe(true);
    expect(owesReply({ ...client, rental: { status: "cancelled", endAt: endedBefore } }, now)).toBe(true);
    // Reserva vigente o sin reserva: sigue la regla de siempre.
    expect(owesReply({ ...client, rental: { status: "active", endAt: endsAfter } }, now)).toBe(true);
    expect(owesReply({ ...client, rental: { status: "reserved", endAt: endsAfter } }, now)).toBe(true);
    expect(owesReply({ ...client, rental: null }, now)).toBe(true);
  });

  it("marcado como respondido: sale hasta que el cliente vuelva a escribir", () => {
    const answered = { ...base, handledAt: base.lastInboundAt };
    expect(owesReply(answered, now)).toBe(false);
    expect(owesReply({ ...answered, lastInboundAt: d("2026-12-08T09:00:00Z") }, now)).toBe(true);
  });

  it("sin mensajes de nadie no está en ninguno de los dos", () => {
    const empty = { lastInboundAt: null, lastOutboundAt: null, handledAt: null, archivedAt: null, category: null, categoryManual: false };
    expect(owesReply(empty, now)).toBe(false);
    expect(awaitsClient(empty)).toBe(false);
  });
});

describe("chats internos (v231)", () => {
  const now = d("2026-12-08T12:00:00Z");
  const conversation = {
    transferredAt: d("2026-12-08T10:00:00Z"),
    lastOutboundAt: null,
    followUpAt: d("2026-12-08T10:00:00Z"),
    followUpByTeam: true,
    lastInboundAt: d("2026-12-08T09:00:00Z"),
    status: "new" as const,
    urgentAt: d("2026-12-08T10:00:00Z"),
    urgentDismissedAt: null,
    alertAt: d("2026-12-08T09:00:00Z"),
    category: "vendor" as const,
    categoryManual: true,
  };
  const ctx = { now, pickupAt: null, urgentHours: 12, owesReply: true };

  it("Equipo o Proveedor a mano no tiene alertas; Proveedor de la IA conserva las suyas", () => {
    expect(chatAlerts(conversation, ctx)).toEqual({ transfer: false, followUp: false, urgent: null });
    expect(chatAlerts({ ...conversation, category: "team" }, ctx)).toEqual({ transfer: false, followUp: false, urgent: null });
    expect(chatAlerts({ ...conversation, categoryManual: false }, ctx)).toEqual({ transfer: true, followUp: true, urgent: "manual" });
  });

  it("al marcarlo interno se apagan las alertas guardadas y se borra la consulta abierta", async () => {
    prismaMock.whatsAppConversation.updateMany.mockReset().mockResolvedValue({ count: 1 });
    await setCategories(["a"], "team");
    const calls = prismaMock.whatsAppConversation.updateMany.mock.calls.map((c) => c[0].data);
    expect(calls[0]).toEqual({ category: "team", categoryManual: true });
    expect(calls[1]).toEqual({
      followUpAt: null,
      followUpByTeam: false,
      urgentAt: null,
      alertAt: null,
      alertTerm: null,
      transferredAt: null,
    });
    expect(prismaMock.whatsAppInquiry.deleteMany).toHaveBeenCalled();
  });

  it("otro tema a mano no toca las alertas", async () => {
    prismaMock.whatsAppConversation.updateMany.mockReset().mockResolvedValue({ count: 1 });
    await setCategories(["a"], "claim");
    expect(prismaMock.whatsAppConversation.updateMany).toHaveBeenCalledTimes(1);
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
