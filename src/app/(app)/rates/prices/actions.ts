"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { isDateKey } from "@/lib/rooms/dates";
import { getWebRatesData } from "@/lib/web-rates-data";
import { formatArs } from "@/lib/contract";
import { daysInRange, parseFxRate, parseUsdPrice, PRICE_CATEGORIES, type ModelUsdPrices } from "@/lib/usd-pricing/core";
import { refreshPricingFx, setAutoPricingFx, setManualPricingFx } from "@/lib/usd-pricing/fx-server";
import { addSpecialDays, logFxEdit, removeSpecialDays, saveHighMonths, saveModelPrices } from "@/lib/usd-pricing/server";
import { requestPricingPublish, requestPricingRestore, runPricingPublish } from "@/lib/usd-pricing/publish-server";

/**
 * Vehículos → Tarifas → Precios en USD (v267). Cualquier usuario puede
 * cambiarlos (decisión del dueño): todo queda en el historial con su nombre.
 * Recién «Publicar en la web» (v268) los lleva a VikRentCar.
 */

const PATH = "/rates/prices";
const MAX_SPECIAL_RUN_DAYS = 31;

export async function saveModelPricesAction(
  wpCarId: number,
  raw: Record<keyof ModelUsdPrices, string>,
): Promise<{ error?: string; changed?: number }> {
  const user = await requireUser();
  const model = (await getWebRatesData()).models.find((m) => m.wpCarId === wpCarId);
  if (!model) return { error: "Ese modelo no está vinculado a un auto propio." };
  const next = {} as ModelUsdPrices;
  for (const c of PRICE_CATEGORIES) {
    const parsed = parseUsdPrice(raw[c] ?? "");
    if ("error" in parsed) return { error: parsed.error };
    next[c] = parsed.value;
  }
  const res = await saveModelPrices(wpCarId, model.name, next, displayName(user));
  revalidatePath(PATH);
  return { changed: res.changed };
}

export async function saveHighMonthsAction(year: number, months: number[]): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!Number.isInteger(year) || year < 2025 || year > 2100) return { error: "Año inválido." };
  if (!months.every((m) => Number.isInteger(m) && m >= 1 && m <= 12)) return { error: "Mes inválido." };
  await saveHighMonths(year, months, displayName(user));
  revalidatePath(PATH);
  return {};
}

export async function addSpecialDaysAction(from: string, to: string, label: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!isDateKey(from) || !isDateKey(to)) return { error: "Elegí las fechas." };
  if (to < from) return { error: "La fecha «hasta» es anterior a «desde»." };
  const keys = daysInRange(from, to);
  if (keys.length > MAX_SPECIAL_RUN_DAYS) return { error: `Un fin de semana largo no puede tener más de ${MAX_SPECIAL_RUN_DAYS} días.` };
  const name = label.trim().slice(0, 60);
  await addSpecialDays(keys, name || null, displayName(user));
  revalidatePath(PATH);
  return {};
}

export async function removeSpecialDaysAction(from: string, to: string): Promise<{ error?: string }> {
  const user = await requireUser();
  if (!isDateKey(from) || !isDateKey(to) || to < from) return { error: "Fechas inválidas." };
  await removeSpecialDays(from, to, displayName(user));
  revalidatePath(PATH);
  return {};
}

export async function refreshFxAction(): Promise<{ error?: string; rate?: number }> {
  await requireUser();
  const res = await refreshPricingFx({ force: true });
  revalidatePath(PATH);
  if (res.status === "error") return { error: `No se pudo traer el dólar blue: ${res.error}` };
  return res.status === "skipped" ? {} : { rate: res.rate };
}

export async function setManualFxAction(raw: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const parsed = parseFxRate(raw);
  if ("error" in parsed) return { error: parsed.error };
  const name = displayName(user);
  await setManualPricingFx(parsed.value, name);
  await logFxEdit(`Dólar de precios fijado a mano en ${formatArs(parsed.value)}`, name);
  revalidatePath(PATH);
  return {};
}

export async function setAutoFxAction(): Promise<{ error?: string }> {
  const user = await requireUser();
  await setAutoPricingFx();
  await logFxEdit("Dólar de precios: vuelve al blue automático", displayName(user));
  await refreshPricingFx({ force: true });
  revalidatePath(PATH);
  return {};
}

/** «Publicar en la web» (v268): queda pendiente y la corrida va después de responder. */
export async function publishPricingAction(): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await requestPricingPublish(displayName(user));
  if (res.error) return res;
  after(async () => {
    await runPricingPublish().catch((err) => console.error("usd pricing publish failed", err));
  });
  revalidatePath(PATH);
  return {};
}

/** «Restaurar la web de antes» (v268): vuelve las temporadas y la tabla de precios a la foto. */
export async function restorePricingAction(): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await requestPricingRestore(displayName(user));
  if (res.error) return res;
  after(async () => {
    await runPricingPublish().catch((err) => console.error("usd pricing restore failed", err));
  });
  revalidatePath(PATH);
  return {};
}
