"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { disableWebRateRule, enableWebRateRule, restoreWebRates } from "@/lib/web-rate-rule-server";

/**
 * Vehículos → Tarifas (v221): la llave que hace que la tabla de precios por
 * días de la web siga la regla de alquiler largo. Solo admin.
 */
export async function enableWebRateRuleAction(): Promise<{ error?: string; rows?: number }> {
  const admin = await requireAdmin();
  const res = await enableWebRateRule(displayName(admin));
  revalidatePath("/rates");
  return res.error ? { error: res.error, rows: res.rows } : { rows: res.rows };
}

export async function disableWebRateRuleAction(): Promise<{ error?: string }> {
  await requireAdmin();
  await disableWebRateRule();
  revalidatePath("/rates");
  return {};
}

export async function restoreWebRatesAction(): Promise<{ error?: string; rows?: number }> {
  const admin = await requireAdmin();
  const res = await restoreWebRates(displayName(admin));
  revalidatePath("/rates");
  return res.error ? { error: res.error, rows: res.rows } : { rows: res.rows };
}
