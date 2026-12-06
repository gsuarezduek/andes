import { describe, it, expect } from "vitest";
import { findWinningRental, planMissingWonInquiries, reservedAt } from "@/lib/whatsapp/inquiry-match";

const d = (s: string) => new Date(s);
const rental = (id: string, at: string, clientPhone: string | null, bookingCreatedAt: string | null = null) => ({
  id,
  createdAt: d(at),
  bookingCreatedAt: bookingCreatedAt ? d(bookingCreatedAt) : null,
  clientPhone,
});

describe("findWinningRental", () => {
  const inquiry = { openedAt: d("2026-12-02T12:00:00Z"), phoneE164: "+5492611234567", rentalId: null };

  it("toma la reserva del mismo teléfono dentro de los 30 días", () => {
    expect(findWinningRental(inquiry, [rental("r1", "2026-12-03T12:00:00Z", "0261 15 123-4567")])?.id).toBe("r1");
  });

  it("una reserva de más de 30 días después ya no es de esta consulta", () => {
    expect(findWinningRental(inquiry, [rental("r1", "2027-01-05T12:00:00Z", "2611234567")])).toBeUndefined();
  });

  it("usa la fecha de carga en VikRentCar, no la de importación", () => {
    // Reservó en la web antes de escribir; el sync la trajo después.
    const r = rental("r1", "2026-12-02T12:10:00Z", "2611234567", "2026-12-02T11:55:00Z");
    expect(reservedAt(r)).toEqual(d("2026-12-02T11:55:00Z"));
    expect(findWinningRental(inquiry, [r])).toBeUndefined();
  });

  it("la reserva vinculada a mano vale aunque tenga otro teléfono", () => {
    expect(findWinningRental({ ...inquiry, rentalId: "r1" }, [rental("r1", "2026-12-03T12:00:00Z", null)])?.id).toBe("r1");
  });
});

describe("planMissingWonInquiries", () => {
  const since = d("2026-11-04T03:00:00Z");
  const conversations = [{ id: "c1", phoneE164: "+5492611234567", rentalId: null }];

  it("un chat que precedió a la reserva del mismo teléfono queda como consulta ganada", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-12-05T12:00:00Z", "+54 261 123-4567")],
      conversations,
      inbound: [
        { conversationId: "c1", createdAt: d("2026-12-03T12:00:00Z") },
        { conversationId: "c1", createdAt: d("2026-12-04T12:00:00Z") },
      ],
      inquiries: [],
      since,
    });
    expect(plan).toEqual([
      { conversationId: "c1", openedAt: d("2026-12-03T12:00:00Z"), wonAt: d("2026-12-05T12:00:00Z"), rentalId: "r1" },
    ]);
  });

  it("si el cliente escribió recién después de reservar, no es una consulta", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-12-05T12:00:00Z", "2611234567")],
      conversations,
      inbound: [{ conversationId: "c1", createdAt: d("2026-12-05T13:00:00Z") }],
      inquiries: [],
      since,
    });
    expect(plan).toEqual([]);
  });

  it("no duplica una consulta que ya existe (abierta, ganada o perdida a mano)", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-12-05T12:00:00Z", "2611234567")],
      conversations,
      inbound: [{ conversationId: "c1", createdAt: d("2026-12-03T12:00:00Z") }],
      inquiries: [{ conversationId: "c1", openedAt: d("2026-12-03T12:00:00Z") }],
      since,
    });
    expect(plan).toEqual([]);
  });

  it("dos reservas de la misma charla son una sola consulta", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-12-05T12:00:00Z", "2611234567"), rental("r2", "2026-12-05T12:30:00Z", "2611234567")],
      conversations,
      inbound: [{ conversationId: "c1", createdAt: d("2026-12-03T12:00:00Z") }],
      inquiries: [],
      since,
    });
    expect(plan.map((p) => p.rentalId)).toEqual(["r1"]);
  });

  it("nada antes de que existieran las etiquetas", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-11-05T12:00:00Z", "2611234567")],
      conversations,
      inbound: [{ conversationId: "c1", createdAt: d("2026-10-20T12:00:00Z") }],
      inquiries: [],
      since,
    });
    expect(plan).toEqual([]);
  });

  it("el vínculo a mano cruza aunque el teléfono no coincida", () => {
    const plan = planMissingWonInquiries({
      rentals: [rental("r1", "2026-12-05T12:00:00Z", "+34 600 000 000")],
      conversations: [{ ...conversations[0], rentalId: "r1" }],
      inbound: [{ conversationId: "c1", createdAt: d("2026-12-04T12:00:00Z") }],
      inquiries: [],
      since,
    });
    expect(plan).toHaveLength(1);
  });
});
