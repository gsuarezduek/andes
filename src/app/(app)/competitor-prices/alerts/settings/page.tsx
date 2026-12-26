import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { getAlertSettings } from "@/lib/competitor-prices/alerts";
import { ButtonLink } from "@/components/ui/button";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "../../nav";
import { AlertSettingsForm } from "./alert-settings-form";
import { SeasonsEditor } from "./seasons-editor";

export const metadata: Metadata = { title: "Configurar alertas — Precios de la competencia — Andes" };

export default async function CompetitorAlertSettingsPage() {
  await requireUser();
  const [settings, categories, overrides, seasons] = await Promise.all([
    getAlertSettings(),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
    prisma.competitorAlertOverride.findMany(),
    prisma.competitorSeason.findMany({ orderBy: { fromMonthDay: "asc" } }),
  ]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Configurar alertas</h1>
            <HelpTip>
              Cuándo avisar. Al guardar se revisan todas las alertas con los valores nuevos.
            </HelpTip>
          </div>
        </div>
        <ButtonLink href="/competitor-prices/alerts" variant="secondary" className="shrink-0">
          ← Alertas
        </ButtonLink>
      </div>

      <CompetitorPricesNav active="/competitor-prices/alerts" />

      <AlertSettingsForm
        settings={settings}
        categories={categories}
        overrides={Object.fromEntries(overrides.map((o) => [`${o.categoryId}.${o.offsetDays}`, o.diffThresholdPct]))}
      />

      <SeasonsEditor seasons={seasons} />
    </div>
  );
}
