"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/user-display";
import { keyToDate } from "@/lib/rooms/dates";
import { parseQuoteInput, type ParsedQuote, type QuoteInput } from "@/lib/competitor-prices/quote-input";
import { after } from "next/server";
import { beginCompetitorPriceCheck, executeCompetitorPriceCheck } from "@/lib/competitor-prices/engine";
import { ADAPTER_KEYS } from "@/lib/competitor-prices/adapters";
import { AUTOMATIC_PRICES_ENABLED, MANUAL_ADAPTER_KEY } from "@/lib/competitor-prices/manual";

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
  if (adapterKey !== MANUAL_ADAPTER_KEY && (!AUTOMATIC_PRICES_ENABLED || !ADAPTER_KEYS.includes(adapterKey)))
    return { error: "Tipo de carga inválido." };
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

/** Precio de una cotización desde un FormData (modal del auto): fechas, total, moneda, link y nota. */
function quoteFromForm(formData: FormData): ParsedQuote | { error: string } {
  const get = (k: string) => String(formData.get(k) ?? "");
  return parseQuoteInput({
    pickupDate: get("pickupDate"),
    returnDate: get("returnDate"),
    total: get("total"),
    currency: get("currency"),
    quoteUrl: get("quoteUrl"),
    note: get("note"),
  });
}

/** Columnas de CompetitorCarPrice desde una cotización ya validada. */
function priceData(q: ParsedQuote) {
  return {
    dailyPrice: q.dailyPrice,
    currency: q.currency,
    note: q.note,
    pickupDate: keyToDate(q.pickupDate),
    returnDate: keyToDate(q.returnDate),
    days: q.days,
    totalPrice: q.totalPrice,
    quoteUrl: q.quoteUrl,
  };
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
/** Agrega un auto a un competidor (los precios se cargan desde "Cargar precios" o el modal del auto). */
export async function createCompetitorCar(
  competitorId: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  await requireUser();
  const label = String(formData.get("label") ?? "").trim();
  if (!label) return { error: "Falta el auto (ej. Fiat Cronos)." };
  const categoryId = await parseCategoryId(formData);
  if (categoryId && typeof categoryId === "object") return categoryId;

  try {
    await prisma.competitorCar.create({ data: { competitorId, label, categoryId } });
  } catch (e) {
    if (isUniqueViolation(e)) return { error: `Este competidor ya tiene "${label}".` };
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
  const quote = quoteFromForm(formData);
  if ("error" in quote) return quote;
  const car = await prisma.competitorCar.findUnique({ where: { id: carId }, select: { id: true } });
  if (!car) return { error: "El auto ya no existe." };

  await prisma.competitorCarPrice.create({
    data: { carId, ...priceData(quote), createdById: user.id, createdByName: displayName(user) },
  });
  revalidateManual();
  return { ok: true };
}

/** Una fila de "Cargar precios". */
export type BulkQuoteRow = QuoteInput & { competitorId: string; categoryId: string; label: string };

export type BulkQuoteResult = { ok: true; saved: number } | { error: string; rowErrors?: Record<number, string> };

/**
 * "Cargar precios": guarda varias cotizaciones de una vez. Valida todas las
 * filas antes de guardar nada (si una falla, no se guarda ninguna y se dice
 * cuál). Cada fila busca el auto del competidor por nombre o lo crea; si la
 * fila trae categoría, el auto queda con esa categoría.
 */
export async function saveCompetitorQuotes(rows: BulkQuoteRow[]): Promise<BulkQuoteResult> {
  const user = await requireUser();
  if (!Array.isArray(rows) || rows.length === 0) return { error: "No hay filas para guardar." };
  if (rows.length > 100) return { error: "Son demasiadas filas: guardá hasta 100 por vez." };

  const [competitors, categories] = await Promise.all([
    prisma.competitor.findMany({ select: { id: true } }),
    prisma.competitorCategory.findMany({ select: { id: true } }),
  ]);
  const competitorIds = new Set(competitors.map((c) => c.id));
  const categoryIds = new Set(categories.map((c) => c.id));

  const rowErrors: Record<number, string> = {};
  const parsed: { competitorId: string; categoryId: string | null; label: string; quote: ParsedQuote }[] = [];
  rows.forEach((row, i) => {
    const label = String(row.label ?? "").trim();
    if (!competitorIds.has(row.competitorId)) return void (rowErrors[i] = "Elegí el competidor.");
    if (!label) return void (rowErrors[i] = "Falta el auto.");
    const categoryId = row.categoryId ? row.categoryId : null;
    if (categoryId && !categoryIds.has(categoryId)) return void (rowErrors[i] = "La categoría ya no existe.");
    const quote = parseQuoteInput(row);
    if ("error" in quote) return void (rowErrors[i] = quote.error);
    parsed.push({ competitorId: row.competitorId, categoryId, label, quote });
  });
  if (Object.keys(rowErrors).length > 0) {
    const n = Object.keys(rowErrors).length;
    return { error: `${n === 1 ? "Hay 1 fila" : `Hay ${n} filas`} con datos para corregir. No se guardó nada.`, rowErrors };
  }

  const createdByName = displayName(user);
  await prisma.$transaction(async (tx) => {
    for (const r of parsed) {
      const car = await tx.competitorCar.upsert({
        where: { competitorId_label: { competitorId: r.competitorId, label: r.label } },
        create: { competitorId: r.competitorId, label: r.label, categoryId: r.categoryId },
        update: r.categoryId ? { categoryId: r.categoryId } : {},
        select: { id: true },
      });
      await tx.competitorCarPrice.create({
        data: { carId: car.id, ...priceData(r.quote), createdById: user.id, createdByName },
      });
    }
  });
  revalidateManual();
  return { ok: true, saved: parsed.length };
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
