"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import type { ModelUsdPrices } from "@/lib/usd-pricing/core";
import { refreshPricingFx } from "@/lib/usd-pricing/fx-server";
import {
  editAddSpecialDays,
  editAutoFx,
  editHighMonths,
  editManualFx,
  editModelPrices,
  editRemoveSpecialDays,
  editWebNotice,
} from "@/lib/usd-pricing/edit";
import { requestPricingPublish, requestPricingRestore, runPricingPublish, syncWebFx } from "@/lib/usd-pricing/publish-server";

/**
 * Vehículos → Tarifas → Precios en USD (v267). Cualquier usuario puede
 * cambiarlos (decisión del dueño): todo queda en el historial con su nombre.
 * Recién «Publicar en la web» (v268) los lleva a VikRentCar.
 */

const PATH = "/rates/prices";

export async function saveModelPricesAction(
  wpCarId: number,
  raw: Record<keyof ModelUsdPrices, string>,
): Promise<{ error?: string; changed?: number }> {
  const user = await requireUser();
  const res = await editModelPrices(wpCarId, raw, displayName(user));
  if ("error" in res) return res;
  revalidatePath(PATH);
  return { changed: res.changed };
}

export async function saveHighMonthsAction(year: number, months: number[]): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await editHighMonths(year, months, displayName(user));
  if ("error" in res) return res;
  revalidatePath(PATH);
  return {};
}

export async function addSpecialDaysAction(from: string, to: string, label: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await editAddSpecialDays(from, to, label, displayName(user));
  if ("error" in res) return res;
  revalidatePath(PATH);
  return {};
}

export async function removeSpecialDaysAction(from: string, to: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const res = await editRemoveSpecialDays(from, to, displayName(user));
  if ("error" in res) return res;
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
  const res = await editManualFx(raw, displayName(user));
  if ("error" in res) return res;
  revalidatePath(PATH);
  return {};
}

export async function setAutoFxAction(): Promise<{ error?: string }> {
  const user = await requireUser();
  await editAutoFx(displayName(user));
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

/** Aviso en la web para retiros a más de N días (v273): se guarda y se manda a la web después de responder. */
export async function saveWebNoticeAction(enabled: boolean, days: string): Promise<{ error?: string }> {
  const user = await requireUser();
  const author = displayName(user);
  const res = await editWebNotice(enabled, days, author);
  if ("error" in res) return res;
  if (res.changed) {
    after(async () => {
      await syncWebFx(author).catch((err) => console.error("web fx push failed", err));
    });
  }
  revalidatePath(PATH);
  return {};
}
