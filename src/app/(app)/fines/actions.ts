"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseAmount } from "@/lib/competitor-prices/quote-input";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { formatDateInput } from "@/lib/datetime";
import { isDateKey, keyToDate } from "@/lib/rooms/dates";
import { isAutoJurisdiction, isFineJurisdiction, MONTHLY_JURISDICTIONS } from "@/lib/traffic-fines/jurisdictions";
import { isFineStatus, monthKeyOf } from "@/lib/traffic-fines/status";
import { claimAutoCheck, matchRentalForFine, occurredAtFrom, runClaimedAutoCheck } from "@/lib/traffic-fines/server";

type Result = { error: string } | { ok: true };

function revalidate() {
  revalidatePath("/fines");
  revalidatePath("/");
}

const fineSchema = z.object({
  vehicleId: z.string().min(1, "Elegí el auto."),
  jurisdiction: z.string().refine(isFineJurisdiction, "Elegí la jurisdicción."),
  actaNumber: z.string().trim().min(1, "Falta el número de acta.").max(60),
  date: z.string().refine(isDateKey, "Falta la fecha de la multa."),
  time: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{2}:\d{2}$/.test(v), "Hora inválida.")
    .optional(),
  place: z.string().trim().max(300).optional(),
  description: z.string().trim().max(1000).optional(),
  amount: z
    .string()
    .trim()
    .refine((v) => v === "" || parseAmount(v) != null, "Monto inválido.")
    .optional(),
  notes: z.string().trim().max(2000).optional(),
});

function field(formData: FormData, name: string): string | undefined {
  const v = formData.get(name);
  return typeof v === "string" ? v : undefined;
}

/** Alta a mano de una multa: cualquier rol. La reserva se asigna sola. */
export async function createFine(formData: FormData): Promise<Result> {
  const user = await requireUser();
  const parsed = fineSchema.safeParse({
    vehicleId: field(formData, "vehicleId"),
    jurisdiction: field(formData, "jurisdiction"),
    actaNumber: field(formData, "actaNumber"),
    date: field(formData, "date"),
    time: field(formData, "time"),
    place: field(formData, "place"),
    description: field(formData, "description"),
    amount: field(formData, "amount"),
    notes: field(formData, "notes"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Datos inválidos." };
  const d = parsed.data;

  const vehicle = await prisma.vehicle.findUnique({ where: { id: d.vehicleId }, select: { id: true } });
  if (!vehicle) return { error: "El auto no existe." };
  const actaNumber = d.actaNumber.replace(/\s/g, "");
  const dup = await prisma.trafficFine.findUnique({
    where: { jurisdiction_actaNumber: { jurisdiction: d.jurisdiction, actaNumber } },
    select: { id: true },
  });
  if (dup) return { error: "Esa acta ya está cargada." };

  const { occurredAt, hasTime } = occurredAtFrom(d.date, d.time || null);
  const { rentalId } = await matchRentalForFine(vehicle.id, occurredAt, hasTime);
  await prisma.trafficFine.create({
    data: {
      vehicleId: vehicle.id,
      jurisdiction: d.jurisdiction,
      actaNumber,
      occurredAt,
      hasTime,
      place: d.place || null,
      description: d.description || null,
      amount: d.amount ? parseAmount(d.amount) : null,
      notes: d.notes || null,
      source: "manual",
      rentalId,
      createdById: user.id,
      createdByName: displayName(user),
    },
  });
  revalidate();
  return { ok: true };
}

/** Estado, monto y nota de una multa: cualquier rol. */
export async function updateFine(id: string, input: { status: string; notes: string; amount: string }): Promise<Result> {
  const user = await requireUser();
  if (!isFineStatus(input.status)) return { error: "Estado inválido." };
  const amountText = input.amount.trim();
  const amount = amountText ? parseAmount(amountText) : null;
  if (amountText && amount == null) return { error: "Monto inválido." };
  const fine = await prisma.trafficFine.findUnique({ where: { id }, select: { status: true } });
  if (!fine) return { error: "La multa no existe." };
  const statusChanged = fine.status !== input.status;
  await prisma.trafficFine.update({
    where: { id },
    data: {
      status: input.status,
      notes: input.notes.trim().slice(0, 2000) || null,
      amount,
      ...(statusChanged ? { statusChangedAt: new Date(), statusChangedByName: displayName(user) } : {}),
    },
  });
  revalidate();
  return { ok: true };
}

/** Elegir a mano la reserva de una multa (o dejarla sin reserva). */
export async function setFineRental(id: string, rentalId: string | null): Promise<Result> {
  const user = await requireUser();
  const fine = await prisma.trafficFine.findUnique({ where: { id }, select: { id: true } });
  if (!fine) return { error: "La multa no existe." };
  if (rentalId) {
    const rental = await prisma.rental.findUnique({ where: { id: rentalId }, select: { id: true } });
    if (!rental) return { error: "La reserva no existe." };
  }
  await prisma.trafficFine.update({ where: { id }, data: { rentalId, rentalSetByName: displayName(user) } });
  revalidate();
  if (rentalId) revalidatePath(`/rentals/${rentalId}`);
  return { ok: true };
}

/** Borrar una multa cargada por error: solo admin. */
export async function deleteFine(id: string): Promise<Result> {
  await requireAdmin();
  await prisma.trafficFine.deleteMany({ where: { id } });
  revalidate();
  return { ok: true };
}

/** Revisión mensual: un empleado marca una jurisdicción como revisada este mes. */
export async function markJurisdictionChecked(jurisdiction: string, note: string): Promise<Result> {
  const user = await requireUser();
  if (!MONTHLY_JURISDICTIONS.some((j) => j.key === jurisdiction)) return { error: "Jurisdicción inválida." };
  const monthKey = monthKeyOf(formatDateInput(new Date()));
  const month = keyToDate(monthKey);
  const existing = await prisma.trafficFineCheck.findUnique({ where: { month_jurisdiction: { month, jurisdiction } } });
  if (existing?.state === "running") return { error: "La consulta automática está corriendo." };
  const from = keyToDate(monthKey);
  const foundCount = await prisma.trafficFine.count({ where: { jurisdiction, createdAt: { gte: from } } });
  const data = {
    source: "manual" as const,
    state: "done",
    foundCount,
    detail: note.trim().slice(0, 500) || null,
    error: null,
    checkedById: user.id,
    checkedByName: displayName(user),
    startedAt: new Date(),
    finishedAt: new Date(),
  };
  await prisma.trafficFineCheck.upsert({
    where: { month_jurisdiction: { month, jurisdiction } },
    create: { month, jurisdiction, ...data },
    update: data,
  });
  revalidate();
  return { ok: true };
}

/** Deshacer un «Revisado» puesto a mano (no la consulta automática). */
export async function unmarkJurisdictionChecked(jurisdiction: string): Promise<Result> {
  await requireUser();
  const month = keyToDate(monthKeyOf(formatDateInput(new Date())));
  await prisma.trafficFineCheck.deleteMany({ where: { month, jurisdiction, source: "manual" } });
  revalidate();
  return { ok: true };
}

/**
 * «Consultar ahora» una consulta automática (Ciudad, Guaymallén): solo admin.
 * Reserva la corrida con candado y la ejecuta después de responder
 * (`after`); el avance se ve por `/api/fines/check-status`.
 */
export async function runAutoCheckNow(jurisdiction: string): Promise<Result> {
  const user = await requireAdmin();
  if (!isAutoJurisdiction(jurisdiction)) return { error: "Esa jurisdicción no se consulta sola." };
  const monthKey = monthKeyOf(formatDateInput(new Date()));
  const checkId = await claimAutoCheck(jurisdiction, monthKey, { id: user.id, name: displayName(user) }, { force: true });
  if (!checkId) return { error: "Ya hay una consulta en curso." };
  after(() => runClaimedAutoCheck(checkId, jurisdiction));
  revalidate();
  return { ok: true };
}
