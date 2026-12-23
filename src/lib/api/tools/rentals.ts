import "server-only";
import { z } from "zod";
import type { Prisma, RentalStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { financeOnlyAccountIds } from "@/lib/finance-only";
import { computeRentalPayments } from "@/lib/rental-payments";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import type { ContractPricing, RentalPayment } from "@/lib/contract";
import { appUrl, assertRange, dayKey, dayRangeUtc, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";

/** Reservas de autos para agentes (v165). */

const RENTAL_STATUSES = ["reserved", "active", "finished", "cancelled", "out_of_service"] as const;

const RENTAL_INCLUDE = {
  vehicle: { select: { id: true, brand: true, model: true, plate: true, name: true } },
} satisfies Prisma.RentalInclude;

type RentalWithVehicle = Prisma.RentalGetPayload<{ include: typeof RENTAL_INCLUDE }>;

function rentalView(r: RentalWithVehicle) {
  const payments = computeRentalPayments(r);
  return {
    id: r.id,
    booking_id: r.wpBookingId,
    status: r.status,
    booking_confirmed: r.bookingConfirmed,
    origin: r.origin,
    language: r.language,
    client: { name: r.clientName, email: r.clientEmail, phone: r.clientPhone, country: r.clientCountry },
    vehicle: r.vehicle
      ? { id: r.vehicle.id, brand_model: vehicleBrandModel(r.vehicle), plate: r.vehicle.plate, nickname: r.vehicle.name }
      : null,
    booked_model: r.bookingModel,
    pickup: { at: when(r.startAt), place: r.bookingPickupPlace },
    return: { at: when(r.endAt), place: r.bookingReturnPlace },
    days: r.bookingDays,
    // En `currency` (pesos, o dólares en una reserva pasada a dólares, v277).
    // `total`: el del contrato si ya hay entrega, si no el de la web.
    payments: {
      currency: payments.currency,
      total: payments.totalRef,
      paid: payments.paidSoFar,
      balance: payments.balance,
      has_contract: payments.hasContract,
      written_off: payments.writeOff ? { amount: payments.writeOff.amount, reason: payments.writeOff.reason } : null,
    },
    verified_at: when(r.verifiedAt),
    url: appUrl(`/rentals/${r.id}`),
  };
}

const listRentals = defineTool({
  name: "list_rentals",
  title: "Reservas de autos",
  description:
    "Reservas/alquileres de autos en un rango de fechas, con cliente, auto, retiro/devolución (hora de Mendoza) y pagos (total, pagado, saldo, en pesos). `date_field` decide qué fecha cae en el rango: retiro, devolución o cualquier día del alquiler (overlap).",
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    date_field: z.enum(["pickup", "return", "overlap"]).default("overlap"),
    status: z
      .array(z.enum(RENTAL_STATUSES))
      .optional()
      .describe("Estados a incluir (por defecto todos menos cancelled y out_of_service)"),
    search: z.string().trim().max(100).optional().describe("Busca por nombre del cliente, patente o N° de reserva de la web"),
    limit: z.number().int().min(1).max(1000).default(200),
  }),
  async run(args) {
    assertRange(args.from, args.to);
    const { start, end } = dayRangeUtc(args.from, args.to);
    const dateWhere: Prisma.RentalWhereInput =
      args.date_field === "pickup"
        ? { startAt: { gte: start, lt: end } }
        : args.date_field === "return"
          ? { endAt: { gte: start, lt: end } }
          : { startAt: { lt: end }, endAt: { gte: start } };
    const statuses: RentalStatus[] = args.status?.length ? args.status : ["reserved", "active", "finished"];
    const search = args.search;
    const bookingNumber = search && /^\d+$/.test(search) ? Number(search) : null;
    const where: Prisma.RentalWhereInput = {
      ...dateWhere,
      status: { in: statuses },
      ...(search
        ? {
            OR: [
              { clientName: { contains: search, mode: "insensitive" } },
              { vehicle: { plate: { contains: search, mode: "insensitive" } } },
              ...(bookingNumber !== null && bookingNumber <= 2_147_483_647 ? [{ wpBookingId: bookingNumber }] : []),
            ],
          }
        : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.rental.findMany({ where, include: RENTAL_INCLUDE, orderBy: { startAt: "asc" }, take: args.limit }),
      prisma.rental.count({ where }),
    ]);
    return { from: args.from, to: args.to, total, truncated: total > rows.length, rentals: rows.map(rentalView) };
  },
});

const getRental = defineTool({
  name: "get_rental",
  title: "Detalle de una reserva",
  description:
    "Una reserva de auto por su id de Andes o su N° de reserva de la web, con las líneas de pago del contrato, los movimientos de Caja vinculados (incluidas garantías) y las notas de equipo sin resolver.",
  input: z.object({
    id: z.string().optional().describe("Id de Andes"),
    booking_id: z.number().int().positive().optional().describe("N° de reserva de la web (VikRentCar)"),
  }),
  async run(args, actor) {
    if (!args.id && !args.booking_id) throw new ToolInputError("Mandá `id` o `booking_id`.");
    const rental = await prisma.rental.findFirst({
      where: args.id ? { id: args.id } : { wpBookingId: args.booking_id },
      include: {
        ...RENTAL_INCLUDE,
        teamNotes: { where: { resolvedAt: null }, orderBy: { createdAt: "desc" }, select: { text: true, createdByName: true, createdAt: true } },
      },
    });
    if (!rental) throw new ToolInputError("No hay ninguna reserva con ese id o número.");

    const hidden = await financeOnlyAccountIds(actor.canSeeFinanceOnly);
    const movements = await prisma.cashMovement.findMany({
      where: {
        rentalId: rental.id,
        deletedAt: null,
        type: { in: ["income", "expense"] },
        ...(hidden.length
          ? { OR: [{ paymentMethodId: null }, { paymentMethodId: { notIn: hidden } }] }
          : {}),
      },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        createdAt: true,
        type: true,
        description: true,
        amount: true,
        currency: true,
        paymentMethodName: true,
        isGuarantee: true,
        guaranteeResolvedAt: true,
        createdByName: true,
      },
    });
    const pricing = rental.pricing as ContractPricing | null;
    const lines: RentalPayment[] = pricing?.payments ?? [];

    return {
      ...rentalView(rental),
      booking_note: rental.bookingNote,
      contract_payments: lines.map((p) => ({
        method: p.methodName,
        amount: p.amount,
        charged: p.adjustedAmount,
        adjustment_percent: p.adjustmentPercent ?? null,
        usd_amount: p.usdAmount ?? null,
        exchange_rate: p.exchangeRate ?? null,
        is_guarantee: !!p.isGuarantee,
        note: p.note ?? null,
      })),
      cash_movements: movements.map((m) => ({
        id: m.id,
        date: when(m.createdAt),
        type: m.type,
        description: m.description,
        amount: Number(m.amount),
        currency: m.currency,
        account: m.paymentMethodName,
        is_guarantee: m.isGuarantee,
        guarantee_status: m.isGuarantee && m.type === "income" ? (m.guaranteeResolvedAt ? "resolved" : "active") : null,
        created_by: m.createdByName ?? "Importado",
      })),
      team_notes: rental.teamNotes.map((n) => ({ text: n.text, by: n.createdByName, at: when(n.createdAt) })),
    };
  },
});

export const RENTAL_TOOLS = [listRentals, getRental];
