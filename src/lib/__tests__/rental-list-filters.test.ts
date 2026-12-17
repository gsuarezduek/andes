import { describe, it, expect } from "vitest";
import { buildRentalWhereClauses, parseRentalListFilters } from "@/lib/rental-list-filters";
import { webOrderNumber } from "@/lib/vikrentcar";

describe("buildRentalWhereClauses — búsqueda por texto", () => {
  it("busca por cliente, patente y código de cupón (texto libre, insensible a mayúsculas)", () => {
    const filters = parseRentalListFilters({ q: "ANDESHOSTING" });
    const { currentWhere } = buildRentalWhereClauses(filters);

    const and = (currentWhere as { AND: unknown[] }).AND;
    const searchClause = and[0] as { OR: unknown[] };
    expect(searchClause.OR).toEqual(
      expect.arrayContaining([
        { clientName: { contains: "ANDESHOSTING", mode: "insensitive" } },
        { vehicle: { plate: { contains: "ANDESHOSTING", mode: "insensitive" } } },
        { bookingCouponCode: { contains: "ANDESHOSTING", mode: "insensitive" } },
      ]),
    );
  });

  it("si el texto es todo dígitos, también busca por N° de orden de VikRentCar", () => {
    const filters = parseRentalListFilters({ q: "2997" });
    const { currentWhere } = buildRentalWhereClauses(filters);

    const and = (currentWhere as { AND: unknown[] }).AND;
    const searchClause = and[0] as { OR: unknown[] };
    expect(searchClause.OR).toContainEqual({ wpBookingId: 2997 });
    // v246: también la orden de una reserva manual publicada en la web.
    expect(searchClause.OR).toContainEqual({ webHold: { wpOrderId: 2997 } });
  });

  it("un número más grande que un Int no busca por orden (Postgres lo rechazaría)", () => {
    const filters = parseRentalListFilters({ q: "99999999999" });
    const { currentWhere } = buildRentalWhereClauses(filters);

    const and = (currentWhere as { AND: unknown[] }).AND;
    const searchClause = and[0] as { OR: unknown[] };
    expect(searchClause.OR).not.toContainEqual({ wpBookingId: 99999999999 });
    expect(searchClause.OR).toHaveLength(3);
  });
});

describe("webOrderNumber", () => {
  it("usa la orden de la web o, en una reserva manual publicada, la que ocupa el auto", () => {
    expect(webOrderNumber({ wpBookingId: 3500, webHold: null })).toBe(3500);
    expect(webOrderNumber({ wpBookingId: null, webHold: { wpOrderId: 3485 } })).toBe(3485);
    expect(webOrderNumber({ wpBookingId: null, webHold: { wpOrderId: null } })).toBeNull();
    expect(webOrderNumber({ wpBookingId: null })).toBeNull();
  });
});
