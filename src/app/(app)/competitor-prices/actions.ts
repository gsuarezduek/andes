"use server";

import { revalidatePath } from "next/cache";
import { Prisma, type Currency } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/user-display";
import { parseDecimal } from "@/lib/number-input";
import { after } from "next/server";
import { beginCompetitorPriceCheck, executeCompetitorPriceCheck } from "@/lib/competitor-prices/engine";
import { ADAPTER_KEYS } from "@/lib/competitor-prices/adapters";
import { MANUAL_ADAPTER_KEY } from "@/lib/competitor-prices/manual";

export type CompetitorFormState = { error?: string; ok?: boolean };

/**
 * Botón "Actualizar precios ahora": abre la corrida (con candado, nunca dos a
 * la vez) y la ejecuta en segundo plano con `after()` — responde al instante.
 * La pantalla sigue el avance por competidor con `/api/competitor-check-status`.
 */
export async function triggerCompetitorPriceCheck(): Promise<CompetitorFormState> {
  await requireUser();
  const begun = await beginCompetitorPriceCheck("manual");
  if ("error" in begun) return { error: begun.error };
  after(async () => {
    try {
      await executeCompetitorPriceCheck(begun.runId);
    } catch (e) {
      console.error("[competitor-prices] la corrida falló:", e);
    }
  });
  return { ok: true };
}

/** Alta de competidor. Por defecto "manual" (sin búsqueda automática, la web es opcional); un adaptador automático exige la web. */
export async function createCompetitor(_prev: CompetitorFormState, formData: FormData): Promise<CompetitorFormState> {
  await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const url = String(formData.get("url") ?? "").trim() || null;
  const adapterKey = String(formData.get("adapterKey") ?? MANUAL_ADAPTER_KEY).trim();
  if (!name) return { error: "Falta el nombre." };
  if (adapterKey !== MANUAL_ADAPTER_KEY && !ADAPTER_KEYS.includes(adapterKey)) return { error: "Tipo de carga inválido." };
  if (adapterKey !== MANUAL_ADAPTER_KEY && !url) return { error: "La búsqueda automática necesita la web del competidor." };

  await prisma.competitor.create({ data: { name, url, adapterKey } });
  revalidatePath("/competitor-prices/competitors");
  revalidatePath("/competitor-prices");
  return { ok: true };
}

export async function toggleCompetitorActive(id: string): Promise<void> {
  await requireUser();
  const competitor = await prisma.competitor.findUnique({ where: { id }, select: { active: true } });
  if (!competitor) return;
  await prisma.competitor.update({ where: { id }, data: { active: !competitor.active } });
  revalidatePath("/competitor-prices/competitors");
  revalidatePath("/competitor-prices");
}

/**
 * Borra un competidor y todo su historial (mappings, checks, precio
 * actual) — a diferencia de "Desactivar", esto no se puede deshacer. Pensado
 * para limpiar un competidor cargado por error o con datos de prueba (ej.
 * adaptador `mock`), no para el uso normal (ahí alcanza con desactivar). Sin
 * `onDelete: Cascade` en el schema (a propósito: un `delete` accidental de
 * un competidor con datos reales no debería poder tirar abajo su historial
 * sin pasar por acá), así que se borra a mano en el orden correcto dentro de
 * una transacción.
 */
export async function deleteCompetitor(id: string): Promise<void> {
  await requireUser();
  await prisma.$transaction([
    prisma.competitorCarPrice.deleteMany({ where: { car: { competitorId: id } } }),
    prisma.competitorCar.deleteMany({ where: { competitorId: id } }),
    prisma.competitorCurrentPrice.deleteMany({ where: { competitorId: id } }),
    prisma.competitorPriceCheck.deleteMany({ where: { competitorId: id } }),
    prisma.competitorCategoryMapping.deleteMany({ where: { competitorId: id } }),
    prisma.competitor.delete({ where: { id } }),
  ]);
  revalidatePath("/competitor-prices/competitors");
  revalidatePath("/competitor-prices/categories");
  revalidatePath("/competitor-prices");
}

/** Confirma (o corrige) a mano la categoría de un rótulo crudo de competidor — recién ahí cuenta para la tabla comparativa. */
export async function confirmCategoryMapping(mappingId: string, formData: FormData): Promise<void> {
  await requireUser();
  const categoryId = String(formData.get("categoryId") ?? "").trim();
  if (!categoryId) return;
  await prisma.competitorCategoryMapping.update({ where: { id: mappingId }, data: { categoryId } });
  revalidatePath("/competitor-prices/categories");
  revalidatePath("/competitor-prices");
}

export async function createCompetitorCategory(formData: FormData): Promise<void> {
  await requireUser();
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return;
  const last = await prisma.competitorCategory.findFirst({ orderBy: { ordering: "desc" } });
  try {
    await prisma.competitorCategory.create({ data: { label, ordering: (last?.ordering ?? 0) + 1 } });
  } catch (e) {
    // Ya existe con ese nombre: no hay nada que crear (antes rompía la página).
    if (!isUniqueViolation(e)) throw e;
  }
  revalidatePath("/competitor-prices/categories");
}

// ---------------------------------------------------------------------------
// Precios cargados a mano (v127): autos de cada competidor + precio por día.
// ---------------------------------------------------------------------------

function revalidateManual() {
  revalidatePath("/competitor-prices/competitors");
  revalidatePath("/competitor-prices");
}

function parsePrice(formData: FormData): { dailyPrice: number; currency: Currency; note: string | null } | { error: string } {
  const dailyPrice = parseDecimal(String(formData.get("dailyPrice") ?? ""));
  if (dailyPrice == null || dailyPrice <= 0) return { error: "Poné un precio por día mayor a cero." };
  const currency = String(formData.get("currency") ?? "ars") === "usd" ? "usd" : "ars";
  const note = String(formData.get("note") ?? "").trim() || null;
  return { dailyPrice: Math.round(dailyPrice * 100) / 100, currency, note };
}

async function parseCategoryId(formData: FormData): Promise<string | null | { error: string }> {
  const categoryId = String(formData.get("categoryId") ?? "").trim();
  if (!categoryId) return null;
  const exists = await prisma.competitorCategory.findUnique({ where: { id: categoryId }, select: { id: true } });
  return exists ? categoryId : { error: "La categoría ya no existe." };
}

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/** Agrega un auto a un competidor junto con su primer precio por día. */
export async function createCompetitorCar(
  competitorId: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  const user = await requireUser();
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { error: "Falta el auto (ej. Fiat Cronos)." };
  const price = parsePrice(formData);
  if ("error" in price) return price;
  const categoryId = await parseCategoryId(formData);
  if (categoryId && typeof categoryId === "object") return categoryId;

  try {
    await prisma.competitorCar.create({
      data: {
        competitorId,
        label,
        categoryId,
        prices: { create: { ...price, createdById: user.id, createdByName: displayName(user) } },
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `Este competidor ya tiene "${label}". Actualizale el precio desde su fila.` };
    throw e;
  }
  revalidateManual();
  return { ok: true };
}

/** Nuevo precio por día de un auto (queda en el historial; el vigente es el más reciente). Cargar el mismo precio sirve para confirmarlo con fecha de hoy. */
export async function addCompetitorCarPrice(
  carId: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  const user = await requireUser();
  const price = parsePrice(formData);
  if ("error" in price) return price;
  const car = await prisma.competitorCar.findUnique({ where: { id: carId }, select: { id: true } });
  if (!car) return { error: "El auto ya no existe." };

  await prisma.competitorCarPrice.create({
    data: { carId, ...price, createdById: user.id, createdByName: displayName(user) },
  });
  revalidateManual();
  return { ok: true };
}

/** Corrige el nombre o la categoría de un auto de un competidor. */
export async function updateCompetitorCar(
  carId: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  await requireUser();
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { error: "Falta el nombre del auto." };
  const categoryId = await parseCategoryId(formData);
  if (categoryId && typeof categoryId === "object") return categoryId;

  try {
    await prisma.competitorCar.update({ where: { id: carId }, data: { label, categoryId } });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `Este competidor ya tiene otro auto llamado "${label}".` };
    throw e;
  }
  revalidateManual();
  return { ok: true };
}

/** Borra un auto de un competidor con todo su historial de precios. */
export async function deleteCompetitorCar(carId: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.$transaction([
    prisma.competitorCarPrice.deleteMany({ where: { carId } }),
    prisma.competitorCar.deleteMany({ where: { id: carId } }),
  ]);
  revalidateManual();
  return { ok: true };
}

/** Borra un precio cargado por error (el vigente pasa a ser el anterior). */
export async function deleteCompetitorCarPrice(priceId: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.competitorCarPrice.deleteMany({ where: { id: priceId } });
  revalidateManual();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Categorías (v128): renombrar y borrar.
// ---------------------------------------------------------------------------

function revalidateCategories() {
  revalidatePath("/competitor-prices", "layout");
  revalidatePath("/vehicles", "layout");
}

/** Renombra una categoría. Todo lo que la usa (autos propios, autos de competidores, precios) la sigue usando con el nombre nuevo. */
export async function renameCompetitorCategory(
  id: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  await requireUser();
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { error: "Falta el nombre." };
  try {
    await prisma.competitorCategory.update({ where: { id }, data: { label } });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `Ya existe una categoría "${label}".` };
    throw e;
  }
  revalidateCategories();
  return { ok: true };
}

/**
 * Borra una categoría y la saca de todo lo que la tenía: los autos propios y
 * los de competidores quedan sin categoría, los rótulos del scraping que
 * estaban confirmados en ella vuelven a la cola de revisión, y su "precio
 * actual" automático se descarta (el historial de precios se conserva, sin
 * categoría). Sin `onDelete` en el schema, así que se hace a mano en una
 * transacción.
 */
export async function deleteCompetitorCategory(id: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.$transaction([
    prisma.vehicle.updateMany({ where: { competitorCategoryId: id }, data: { competitorCategoryId: null } }),
    prisma.competitorCar.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCategoryMapping.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCategoryMapping.updateMany({ where: { suggestedCategoryId: id }, data: { suggestedCategoryId: null } }),
    prisma.competitorPriceCheck.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCurrentPrice.deleteMany({ where: { categoryId: id } }),
    prisma.competitorCategory.deleteMany({ where: { id } }),
  ]);
  revalidateCategories();
  return { ok: true };
}
