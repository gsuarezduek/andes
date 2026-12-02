"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/user-display";
import { keyToDate } from "@/lib/rooms/dates";
import {
  parseBulkRows,
  parseQuoteInput,
  type BulkQuoteRow,
  type ParsedQuote,
} from "@/lib/competitor-prices/quote-input";
import { after } from "next/server";
import { beginCompetitorPriceCheck, executeCompetitorPriceCheck } from "@/lib/competitor-prices/engine";
import { ADAPTER_KEYS } from "@/lib/competitor-prices/adapters";
import { refreshCompetitorAlerts } from "@/lib/competitor-prices/alerts";
import { moveInOrder } from "@/lib/competitor-prices/ordering";
import { AUTOMATIC_PRICES_ENABLED, MANUAL_ADAPTER_KEY, normalizeQuoteUrl } from "@/lib/competitor-prices/manual";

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

  const last = await prisma.competitor.findFirst({ orderBy: { ordering: "desc" }, select: { ordering: true } });
  await prisma.competitor.create({ data: { name, url, adapterKey, ordering: (last?.ordering ?? 0) + 1 } });
  await revalidateManual();
  return { ok: true };
}

export async function toggleCompetitorActive(id: string): Promise<void> {
  await requireUser();
  const competitor = await prisma.competitor.findUnique({ where: { id }, select: { active: true } });
  if (!competitor) return;
  await prisma.competitor.update({ where: { id }, data: { active: !competitor.active } });
  await revalidateManual();
}

/** v139: sube o baja un competidor en el orden de la tabla y las listas (dentro de activos o de inactivos). */
export async function moveCompetitor(id: string, direction: "up" | "down"): Promise<CompetitorFormState> {
  await requireUser();
  const list = await prisma.competitor.findMany({
    orderBy: [{ active: "desc" }, { ordering: "asc" }, { name: "asc" }],
    select: { id: true, active: true },
  });
  const next = moveInOrder(list, id, direction === "up" ? "up" : "down");
  if (!next) return { ok: true };
  await prisma.$transaction(next.map((c) => prisma.competitor.update({ where: { id: c.id }, data: { ordering: c.ordering } })));
  // Solo cambia el orden: no hace falta reevaluar las alertas.
  revalidatePath("/competitor-prices", "layout");
  return { ok: true };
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
    prisma.competitorStockout.deleteMany({ where: { competitorId: id } }),
    prisma.competitorCurrentPrice.deleteMany({ where: { competitorId: id } }),
    prisma.competitorPriceCheck.deleteMany({ where: { competitorId: id } }),
    prisma.competitorCategoryMapping.deleteMany({ where: { competitorId: id } }),
    prisma.competitor.delete({ where: { id } }),
  ]);
  await revalidateManual();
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
  await revalidateCategories();
}

// ---------------------------------------------------------------------------
// Precios cargados a mano (v127): autos de cada competidor + precio por día.
// ---------------------------------------------------------------------------

/** Después de cualquier cambio de precios: reevalúa las alertas (v136) y refresca la sección. */
async function revalidateManual() {
  await refreshCompetitorAlerts();
  revalidatePath("/competitor-prices", "layout");
}

/** Precio de una cotización desde un FormData (modal del auto): fechas, total, moneda, disponibilidad, modelo, lugar, link y nota. */
function quoteFromForm(formData: FormData): ParsedQuote | { error: string } {
  const get = (k: string) => String(formData.get(k) ?? "");
  return parseQuoteInput({
    pickupDate: get("pickupDate"),
    returnDate: get("returnDate"),
    total: get("total"),
    currency: get("currency"),
    quoteUrl: get("quoteUrl"),
    note: get("note"),
    availability: get("availability"),
    quotedModel: get("quotedModel"),
    location: get("location"),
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
    availability: q.availability,
    quotedModel: q.quotedModel,
    location: q.location,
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
  await revalidateManual();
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
  await revalidateManual();
  return { ok: true };
}

export type BulkQuoteResult =
  | { ok: true; saved: number; stockouts: number }
  | { error: string; rowErrors?: Record<number, string> };

/**
 * "Cargar precios": guarda varias cotizaciones de una vez. Valida todas las
 * filas antes de guardar nada (si una falla, no se guarda ninguna y se dice
 * cuál, `parseBulkRows`). Cada fila con precio busca el auto del competidor
 * por nombre o lo crea; si trae categoría, el auto queda con esa categoría.
 * Las filas "Sin disponibilidad" (v135) se guardan como CompetitorStockout,
 * sin precio ni auto.
 */
export async function saveCompetitorQuotes(rows: BulkQuoteRow[]): Promise<BulkQuoteResult> {
  const user = await requireUser();
  if (!Array.isArray(rows) || rows.length === 0) return { error: "No hay filas para guardar." };
  if (rows.length > 100) return { error: "Son demasiadas filas: guardá hasta 100 por vez." };

  const [competitors, categories] = await Promise.all([
    prisma.competitor.findMany({ select: { id: true } }),
    prisma.competitorCategory.findMany({ select: { id: true } }),
  ]);
  const parsed = parseBulkRows(rows, {
    competitorIds: new Set(competitors.map((c) => c.id)),
    categoryIds: new Set(categories.map((c) => c.id)),
  });
  if ("rowErrors" in parsed) {
    const n = Object.keys(parsed.rowErrors).length;
    return {
      error: `${n === 1 ? "Hay 1 fila" : `Hay ${n} filas`} con datos para corregir. No se guardó nada.`,
      rowErrors: parsed.rowErrors,
    };
  }

  const createdByName = displayName(user);
  await prisma.$transaction(async (tx) => {
    for (const r of parsed.prices) {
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
    for (const r of parsed.stockouts) {
      await tx.competitorStockout.create({
        data: {
          competitorId: r.competitorId,
          categoryId: r.categoryId,
          carLabel: r.carLabel,
          pickupDate: keyToDate(r.stockout.pickupDate),
          returnDate: keyToDate(r.stockout.returnDate),
          days: r.stockout.days,
          note: r.stockout.note,
          location: r.stockout.location,
          quoteUrl: r.stockout.quoteUrl,
          createdById: user.id,
          createdByName,
        },
      });
    }
  });
  await revalidateManual();
  return { ok: true, saved: parsed.prices.length, stockouts: parsed.stockouts.length };
}

/**
 * v135: corrige nota, lugar y link (y, en un precio, el modelo cotizado y la
 * disponibilidad) de una cotización ya cargada, en el lugar: no suma una fila
 * al historial ni cambia la fecha de cotización.
 */
export async function updateCompetitorQuoteDetails(
  kind: "price" | "stockout",
  id: string,
  _prev: CompetitorFormState,
  formData: FormData,
): Promise<CompetitorFormState> {
  await requireUser();
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const url = normalizeQuoteUrl(get("quoteUrl"));
  if (url && typeof url === "object") return url;
  const common = { note: get("note") || null, location: get("location") || null, quoteUrl: url };

  if (kind === "stockout") {
    const { count } = await prisma.competitorStockout.updateMany({ where: { id }, data: common });
    if (count === 0) return { error: "Ese registro ya no existe." };
  } else {
    const price = await prisma.competitorCarPrice.findUnique({ where: { id }, select: { car: { select: { label: true } } } });
    if (!price) return { error: "Esa cotización ya no existe." };
    const quotedModel = get("quotedModel");
    await prisma.competitorCarPrice.update({
      where: { id },
      data: {
        ...common,
        quotedModel: quotedModel && quotedModel.toLowerCase() !== price.car.label.toLowerCase() ? quotedModel : null,
        availability: get("availability") === "limited" ? "limited" : "available",
      },
    });
  }
  await revalidateManual();
  return { ok: true };
}

/** Borra un "Sin disponibilidad" cargado por error. */
export async function deleteCompetitorStockout(id: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.competitorStockout.deleteMany({ where: { id } });
  await revalidateManual();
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
  await revalidateManual();
  return { ok: true };
}

/** Borra un auto de un competidor con todo su historial de precios. */
export async function deleteCompetitorCar(carId: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.$transaction([
    prisma.competitorCarPrice.deleteMany({ where: { carId } }),
    prisma.competitorCar.deleteMany({ where: { id: carId } }),
  ]);
  await revalidateManual();
  return { ok: true };
}

/** Borra un precio cargado por error (el vigente pasa a ser el anterior). */
export async function deleteCompetitorCarPrice(priceId: string): Promise<CompetitorFormState> {
  await requireUser();
  await prisma.competitorCarPrice.deleteMany({ where: { id: priceId } });
  await revalidateManual();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Categorías (v128): renombrar y borrar.
// ---------------------------------------------------------------------------

async function revalidateCategories() {
  await refreshCompetitorAlerts();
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
  await revalidateCategories();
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
    prisma.competitorStockout.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorAlertOverride.deleteMany({ where: { categoryId: id } }),
    prisma.competitorAlert.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCategoryMapping.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCategoryMapping.updateMany({ where: { suggestedCategoryId: id }, data: { suggestedCategoryId: null } }),
    prisma.competitorPriceCheck.updateMany({ where: { categoryId: id }, data: { categoryId: null } }),
    prisma.competitorCurrentPrice.deleteMany({ where: { categoryId: id } }),
    prisma.competitorCategory.deleteMany({ where: { id } }),
  ]);
  await revalidateCategories();
  return { ok: true };
}
