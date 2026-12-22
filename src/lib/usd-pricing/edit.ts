import "server-only";
import { isDateKey } from "@/lib/rooms/dates";
import { formatArs } from "@/lib/contract";
import { getWebRatesData } from "@/lib/web-rates-data";
import { prisma } from "@/lib/prisma";
import { daysInRange, parseFxRate, parseUsdPrice, PRICE_CATEGORIES, type ModelUsdPrices } from "./core";
import { refreshPricingFx, setAutoPricingFx, setManualPricingFx } from "./fx-server";
import { addSpecialDays, logFxEdit, removeSpecialDays, saveHighMonths, saveModelPrices } from "./server";
import { parseNoticeDays } from "./web-fx";

/**
 * Cambios de los precios en USD (v267, v268) con su validación: los usan la
 * pantalla (`/rates/prices/actions.ts`) y los agentes (`src/lib/api/tools/pricing.ts`),
 * así los dos aceptan y rechazan lo mismo. Devuelven `{ error }` en vez de tirar.
 */

export const MAX_SPECIAL_RUN_DAYS = 31;

/** Los cuatro precios de un modelo; cada valor como se escribe en la pantalla ("" = sin precio). */
export async function editModelPrices(
  wpCarId: number,
  raw: Record<keyof ModelUsdPrices, string>,
  authorName: string,
): Promise<{ error: string } | { changed: number; name: string; prices: ModelUsdPrices }> {
  const model = (await getWebRatesData()).models.find((m) => m.wpCarId === wpCarId);
  if (!model) return { error: "Ese modelo no está vinculado a un auto propio." };
  const next = {} as ModelUsdPrices;
  for (const c of PRICE_CATEGORIES) {
    const parsed = parseUsdPrice(raw[c] ?? "");
    if ("error" in parsed) return { error: parsed.error };
    next[c] = parsed.value;
  }
  const res = await saveModelPrices(wpCarId, model.name, next, authorName);
  return { changed: res.changed, name: model.name, prices: next };
}

export async function editHighMonths(
  year: number,
  months: number[],
  authorName: string,
): Promise<{ error: string } | { changed: boolean }> {
  if (!Number.isInteger(year) || year < 2025 || year > 2100) return { error: "Año inválido." };
  if (!months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12)) return { error: "Mes inválido." };
  return saveHighMonths(year, months, authorName);
}

export async function editAddSpecialDays(
  from: string,
  to: string,
  label: string,
  authorName: string,
): Promise<{ error: string } | { days: number }> {
  if (!isDateKey(from) || !isDateKey(to)) return { error: "Elegí las fechas." };
  if (to < from) return { error: "La fecha «hasta» es anterior a «desde»." };
  const keys = daysInRange(from, to);
  if (keys.length > MAX_SPECIAL_RUN_DAYS) return { error: `Un fin de semana largo no puede tener más de ${MAX_SPECIAL_RUN_DAYS} días.` };
  const name = label.trim().slice(0, 60);
  await addSpecialDays(keys, name || null, authorName);
  return { days: keys.length };
}

export async function editRemoveSpecialDays(
  from: string,
  to: string,
  authorName: string,
): Promise<{ error: string } | { removed: number }> {
  if (!isDateKey(from) || !isDateKey(to) || to < from) return { error: "Fechas inválidas." };
  return removeSpecialDays(from, to, authorName);
}

/** Fija a mano el dólar de precios (texto como en la pantalla: "1.705" o "1705,50"). */
export async function editManualFx(raw: string, authorName: string): Promise<{ error: string } | { rate: number }> {
  const parsed = parseFxRate(raw);
  if ("error" in parsed) return { error: parsed.error };
  await setManualPricingFx(parsed.value, authorName);
  await logFxEdit(`Dólar de precios fijado a mano en ${formatArs(parsed.value)}`, authorName);
  return { rate: parsed.value };
}

/** Vuelve al blue automático y lo consulta en el momento. */
export async function editAutoFx(authorName: string): Promise<{ rate: number | null; error?: string }> {
  await setAutoPricingFx();
  await logFxEdit("Dólar de precios: vuelve al blue automático", authorName);
  const res = await refreshPricingFx({ force: true });
  if (res.status === "error") return { rate: null, error: `No se pudo traer el dólar blue: ${res.error}` };
  return { rate: res.status === "skipped" ? null : res.rate };
}

/**
 * Aviso en la web para retiros a más de N días (v273): el precio está en USD y
 * los pesos dependen del dólar del día en que se paga. Solo guarda: lo manda
 * a la web `syncWebFx` (el que llama decide si en el momento o con `after()`).
 */
export async function editWebNotice(
  enabled: boolean,
  rawDays: string | number,
  authorName: string,
): Promise<{ error: string } | { changed: boolean; enabled: boolean; days: number }> {
  const parsed = parseNoticeDays(rawDays);
  if ("error" in parsed) return { error: parsed.error };
  const days = parsed.value;
  const prev = await prisma.pricingFxSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  if (prev.webNoticeEnabled === enabled && prev.webNoticeDays === days) return { changed: false, enabled, days };
  await prisma.pricingFxSettings.update({ where: { id: 1 }, data: { webNoticeEnabled: enabled, webNoticeDays: days } });
  await logFxEdit(
    enabled
      ? `Aviso en la web para retiros a más de ${days} días: prendido`
      : "Aviso en la web para retiros lejanos: apagado",
    authorName,
  );
  return { changed: true, enabled, days };
}
