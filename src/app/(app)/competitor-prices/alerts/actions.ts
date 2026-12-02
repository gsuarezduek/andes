"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { displayName } from "@/lib/user-display";
import { refreshCompetitorAlerts } from "@/lib/competitor-prices/alerts";
import { getCompetitorPriceSettings } from "@/lib/competitor-prices/settings";
import { parseAlertSettingsForm } from "@/lib/competitor-prices/alert-settings-form";

export type AlertFormState = { error?: string; ok?: boolean };

function revalidateAlerts() {
  revalidatePath("/competitor-prices", "layout");
}

export async function markCompetitorAlertSeen(id: string): Promise<AlertFormState> {
  await requireUser();
  await prisma.competitorAlert.updateMany({ where: { id, status: "new" }, data: { status: "seen", seenAt: new Date() } });
  revalidateAlerts();
  return { ok: true };
}

export async function markAllCompetitorAlertsSeen(): Promise<AlertFormState> {
  await requireUser();
  await prisma.competitorAlert.updateMany({ where: { status: "new" }, data: { status: "seen", seenAt: new Date() } });
  revalidateAlerts();
  return { ok: true };
}

/**
 * Resolver a mano, con comentario opcional. Queda `snoozed`: si la condición
 * sigue, no se vuelve a abrir; cuando deja de cumplirse se libera, y si
 * después vuelve se abre una alerta nueva.
 */
export async function resolveCompetitorAlert(
  id: string,
  _prev: AlertFormState,
  formData: FormData,
): Promise<AlertFormState> {
  const user = await requireUser();
  const comment = String(formData.get("comment") ?? "").trim();
  const { count } = await prisma.competitorAlert.updateMany({
    where: { id, status: { in: ["new", "seen"] } },
    data: {
      status: "resolved",
      snoozed: true,
      resolvedAt: new Date(),
      seenAt: new Date(),
      resolvedById: user.id,
      resolvedByName: displayName(user),
      resolutionReason: comment || null,
    },
  });
  if (count === 0) return { error: "La alerta ya estaba resuelta." };
  // Si la condición ya no se cumple, libera el "no volver a avisar" al toque.
  await refreshCompetitorAlerts();
  revalidateAlerts();
  return { ok: true };
}

export async function saveCompetitorAlertSettings(_prev: AlertFormState, formData: FormData): Promise<AlertFormState> {
  await requireUser();
  const [categories, priceSettings] = await Promise.all([
    prisma.competitorCategory.findMany({ select: { id: true } }),
    getCompetitorPriceSettings(),
  ]);
  const parsed = parseAlertSettingsForm(
    (k) => formData.get(k)?.toString() ?? null,
    [...formData.entries()].map(([k, v]) => [k, String(v)] as [string, string]),
    { categoryIds: new Set(categories.map((c) => c.id)), offsets: priceSettings.offsetsDays },
  );
  if ("error" in parsed) return { error: parsed.error };
  const { settings, staleDays, overrides } = parsed;

  await prisma.$transaction([
    prisma.competitorAlertSettings.upsert({ where: { id: 1 }, create: { id: 1, ...settings }, update: settings }),
    prisma.competitorPriceSettings.upsert({
      where: { id: 1 },
      create: { id: 1, stalePriceDays: staleDays },
      update: { stalePriceDays: staleDays },
    }),
    prisma.competitorAlertOverride.deleteMany({}),
    prisma.competitorAlertOverride.createMany({ data: overrides }),
  ]);
  await refreshCompetitorAlerts();
  revalidateAlerts();
  return { ok: true };
}
