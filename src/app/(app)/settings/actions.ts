"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { parseDecimal } from "@/lib/number-input";
import { formatArs } from "@/lib/contract";
import { diffFields } from "@/lib/movement-audit";
import { parseMonthlyReportRoles } from "@/lib/email/monthly-report-recipients";
import { formatLongRentalTiers, parseLongRentalTiers } from "@/lib/long-rental-discount";

const CONDITION_LABELS = {
  kmPerDay: "Km por día",
  extraKmRate: "Km extra",
  extraHourPercent: "Hora extra (%)",
  deductible: "Franquicia/Garantía estándar (autos)",
  deductibleReduced: "Franquicia/Garantía con mejora de seguro (autos)",
  deductibleTruck: "Franquicia/Garantía estándar (camionetas)",
  deductibleReducedTruck: "Franquicia/Garantía con mejora de seguro (camionetas)",
  kmPackPrice: "Precio por pack de KM (autos)",
  kmPackPriceTruck: "Precio por pack de KM (camionetas)",
  sendHandoverActa: "Enviar Acta de Entrega",
  sendReturnActa: "Enviar Acta de Devolución",
  serviceOverdueRedPercent: "Service vencido: % de gracia antes de pasar a rojo",
  longRentalTiers: "Descuento por alquiler largo",
} as const;

const CONDITION_MONEY_FIELDS = new Set([
  "extraKmRate",
  "deductible",
  "deductibleReduced",
  "deductibleTruck",
  "deductibleReducedTruck",
  "kmPackPrice",
  "kmPackPriceTruck",
]);

function formatConditionValue(key: string | number | symbol, v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (CONDITION_MONEY_FIELDS.has(String(key))) return formatArs(Number(v));
  return String(v);
}

/** JSON de un input oculto, o null si no viene o no parsea. */
function parseJsonOrNull(v: FormDataEntryValue | null): unknown {
  try {
    return JSON.parse(String(v ?? ""));
  } catch {
    return null;
  }
}

/** Entero no negativo, o null si el campo viene vacío. */
function intOrNull(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  const n = Math.round(Number(s));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Importe no negativo (acepta coma o punto decimal), o null si viene vacío. */
function moneyOrNull(v: FormDataEntryValue | null): number | null {
  const n = parseDecimal(String(v ?? ""));
  return n !== undefined && n >= 0 ? n : null;
}

/**
 * Guarda las condiciones económicas precargadas (plantilla global, singleton
 * id = 1). Son los valores por defecto que el empleado ve en el paso
 * "Condiciones" de la entrega. La hora extra es un % de la tarifa diaria.
 */
export async function saveConditions(formData: FormData) {
  const user = await requireAdmin();
  const data = {
    kmPerDay: intOrNull(formData.get("kmPerDay")),
    extraKmRate: moneyOrNull(formData.get("extraKmRate")),
    extraHourPercent: intOrNull(formData.get("extraHourPercent")),
    deductible: moneyOrNull(formData.get("deductible")),
    deductibleReduced: moneyOrNull(formData.get("deductibleReduced")),
    deductibleTruck: moneyOrNull(formData.get("deductibleTruck")),
    deductibleReducedTruck: moneyOrNull(formData.get("deductibleReducedTruck")),
    kmPackPrice: moneyOrNull(formData.get("kmPackPrice")),
    kmPackPriceTruck: moneyOrNull(formData.get("kmPackPriceTruck")),
    serviceOverdueRedPercent: intOrNull(formData.get("serviceOverdueRedPercent")),
    longRentalTiers: parseLongRentalTiers(parseJsonOrNull(formData.get("longRentalTiers"))),
  };

  const existing = await prisma.conditionSettings.findUnique({ where: { id: 1 } });
  // Son condiciones económicas que se precargan en cada entrega — un cambio
  // acá afecta a todos los alquileres siguientes en silencio. Queda quién
  // cambió qué y cuándo, mismo criterio que el historial de ediciones de Caja.
  const changes = existing
    ? diffFields(
        {
          kmPerDay: existing.kmPerDay,
          extraKmRate: existing.extraKmRate != null ? Number(existing.extraKmRate) : null,
          extraHourPercent: existing.extraHourPercent,
          deductible: existing.deductible != null ? Number(existing.deductible) : null,
          deductibleReduced: existing.deductibleReduced != null ? Number(existing.deductibleReduced) : null,
          deductibleTruck: existing.deductibleTruck != null ? Number(existing.deductibleTruck) : null,
          deductibleReducedTruck: existing.deductibleReducedTruck != null ? Number(existing.deductibleReducedTruck) : null,
          kmPackPrice: existing.kmPackPrice != null ? Number(existing.kmPackPrice) : null,
          kmPackPriceTruck: existing.kmPackPriceTruck != null ? Number(existing.kmPackPriceTruck) : null,
          serviceOverdueRedPercent: existing.serviceOverdueRedPercent,
          // Los tramos se comparan como texto ("10 % más de 7 días, …"): así queda legible en el historial.
          longRentalTiers: formatLongRentalTiers(parseLongRentalTiers(existing.longRentalTiers)),
        },
        { ...data, longRentalTiers: formatLongRentalTiers(data.longRentalTiers) },
        CONDITION_LABELS,
        formatConditionValue,
      )
    : [];

  await prisma.$transaction([
    prisma.conditionSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data },
      update: data,
    }),
    ...(changes.length > 0
      ? [
          prisma.conditionSettingsEdit.create({
            data: { changes, editedById: user.id, editedByName: displayName(user) },
          }),
        ]
      : []),
  ]);
  revalidatePath("/settings/general");
  redirect("/settings/general?saved=1");
}

/** Texto recortado, o null si el campo viene vacío (→ usa el default del sistema). */
function strOrNull(v: FormDataEntryValue | null): string | null {
  const s = String(v ?? "").trim();
  return s === "" ? null : s;
}

/**
 * Guarda los overrides de los correos transaccionales y la casilla remitente
 * (singleton id = 1). Un campo vacío vuelve al texto por defecto del diccionario
 * i18n. `fromAddress` pisa la env var EMAIL_FROM.
 */
export async function saveEmailSettings(formData: FormData) {
  const user = await requireAdmin();
  const fields = [
    "fromAddress",
    "esHandoverSubject",
    "esReturnSubject",
    "esGreeting",
    "esHandoverBody",
    "esReturnBody",
    "esAttachmentNote",
    "esRegards",
    "enHandoverSubject",
    "enReturnSubject",
    "enGreeting",
    "enHandoverBody",
    "enReturnBody",
    "enAttachmentNote",
    "enRegards",
  ] as const;
  const data = Object.fromEntries(
    fields.map((f) => [f, strOrNull(formData.get(f))]),
  ) as Record<(typeof fields)[number], string | null>;

  const monthly = {
    monthlyReportRoles: parseMonthlyReportRoles(formData.getAll("monthlyReportRoles")),
    monthlyReportToOwner: formData.get("monthlyReportToOwner") === "on",
  };

  // El envío de actas al cliente vive en ConditionSettings (de cuando estaba en
  // "Condiciones y checklist"); el cambio queda en su mismo historial.
  const acta = {
    sendHandoverActa: formData.get("sendHandoverActa") === "on",
    sendReturnActa: formData.get("sendReturnActa") === "on",
  };
  const existing = await prisma.conditionSettings.findUnique({
    where: { id: 1 },
    select: { sendHandoverActa: true, sendReturnActa: true },
  });
  const changes = diffFields(
    {
      sendHandoverActa: existing?.sendHandoverActa ?? true,
      sendReturnActa: existing?.sendReturnActa ?? true,
    },
    acta,
    CONDITION_LABELS,
    formatConditionValue,
  );

  await prisma.$transaction([
    prisma.emailSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data, ...monthly },
      update: { ...data, ...monthly },
    }),
    prisma.conditionSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...acta },
      update: acta,
    }),
    ...(changes.length > 0
      ? [
          prisma.conditionSettingsEdit.create({
            data: { changes, editedById: user.id, editedByName: displayName(user) },
          }),
        ]
      : []),
  ]);
  revalidatePath("/settings/emails");
  revalidatePath("/settings/general");
  redirect("/settings/emails?saved=1");
}

/**
 * Guarda el orden de los autos en el calendario. `orderedIds` es la lista de
 * ids de vehículos en el orden deseado (de arriba hacia abajo); se persiste como
 * `sortOrder = posición` (0, 1, 2, …). Alimenta la vista Calendario.
 */
export async function saveCalendarOrder(orderedIds: string[]): Promise<{ ok: boolean }> {
  await requireAdmin();
  const ids = Array.isArray(orderedIds) ? orderedIds.filter((x) => typeof x === "string") : [];
  if (ids.length === 0) return { ok: false };

  await prisma.$transaction(
    ids.map((id, index) => prisma.vehicle.update({ where: { id }, data: { sortOrder: index } })),
  );
  revalidatePath("/settings/calendar");
  revalidatePath("/calendar");
  return { ok: true };
}
