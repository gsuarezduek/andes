import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "../nav";
import { BulkQuoteForm, type BulkOptions } from "./bulk-quote-form";
import { getLoadQuality } from "@/lib/competitor-prices/alerts";

export const metadata: Metadata = { title: "Cargar precios — Precios de la competencia — Andes" };

export default async function LoadCompetitorPricesPage() {
  await requireUser();
  const [competitors, categories, cars, quality] = await Promise.all([
    prisma.competitor.findMany({
      where: { active: true },
      orderBy: [{ ordering: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
    prisma.competitorCar.findMany({
      where: { competitor: { active: true } },
      orderBy: { label: "asc" },
      select: { competitorId: true, label: true, categoryId: true },
    }),
    getLoadQuality(),
  ]);

  const carsByCompetitor: BulkOptions["carsByCompetitor"] = {};
  for (const car of cars) {
    (carsByCompetitor[car.competitorId] ??= []).push({ label: car.label, categoryId: car.categoryId });
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div>
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Cargar precios</h1>
          <HelpTip>
            Varias cotizaciones de una vez. Con las fechas y el total se calcula el precio por día; si el auto no existe
            todavía para ese competidor, se crea.
          </HelpTip>
        </div>
      </div>

      <CompetitorPricesNav active="/competitor-prices/load" />

      {competitors.length === 0 ? (
        <p className="rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/50">
          Primero agregá un competidor en Competidores.
        </p>
      ) : (
        <BulkQuoteForm options={{ competitors, categories, carsByCompetitor }} quality={quality} />
      )}
    </div>
  );
}
