import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { requireUser } from "@/lib/auth-helpers";
import { getComparisonData } from "@/lib/competitor-prices/comparison";
import { ButtonLink } from "@/components/ui/button";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "./nav";
import { ComparisonTable, type AlertMarks } from "./comparison-table";
import { prisma } from "@/lib/prisma";
import { seasonLabelsFor } from "@/lib/competitor-prices/seasons";
import { AutoUpdatePanel } from "./auto-update-panel";
import { formatDateKey } from "@/lib/competitor-prices/manual";
import { getAutoUpdateStatus } from "@/lib/competitor-prices/status";

export const metadata: Metadata = { title: "Precios de la competencia — Andes" };

export default async function CompetitorPricesPage({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string; focus?: string }>;
}) {
  await requireUser();
  const { offset, focus } = await searchParams;
  const offsetRaw = offset != null ? Number(offset) : undefined;
  const [data, autoStatus] = await Promise.all([
    getComparisonData(Number.isFinite(offsetRaw) ? offsetRaw : undefined),
    getAutoUpdateStatus(),
  ]);
  // Alertas abiertas de esta vista: marcan la categoría (y la celda del competidor, si es suya).
  const openAlerts = await prisma.competitorAlert.findMany({
    where: { status: { in: ["new", "seen"] }, offsetDays: data.offsetDays, categoryId: { not: null } },
    select: { categoryId: true, competitorId: true, status: true },
  });
  const seasons = seasonLabelsFor(data.targetKey, await prisma.competitorSeason.findMany({ orderBy: { fromMonthDay: "asc" } }));
  const alertMarks: AlertMarks = {};
  for (const a of openAlerts) {
    const m = (alertMarks[a.categoryId as string] ??= { count: 0, hasNew: false, competitorIds: [] });
    m.count += 1;
    m.hasNew ||= a.status === "new";
    if (a.competitorId) m.competitorIds.push(a.competitorId);
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Precios de la competencia</h1>
        <p className="text-sm text-foreground/60">
          Comparación rápida contra otras rentadoras de Mendoza, por categoría de vehículo.
        </p>
      </div>

      <CompetitorPricesNav active="/competitor-prices" />

      {data.hasAutomatic ? <AutoUpdatePanel initial={autoStatus} /> : null}

      {data.offsetsAvailable.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          {data.offsetsAvailable.map((o) => (
            <ButtonLink
              key={o}
              href={`/competitor-prices?offset=${o}`}
              variant={o === data.offsetDays ? "primary" : "secondary"}
            >
              {o === 0 ? "Hoy" : `+${o} días`}
            </ButtonLink>
          ))}
          <span className="text-xs text-foreground/50">
            Retiro {formatDateKey(data.targetKey)} (± {data.toleranceDays} días)
          </span>
          {seasons.length ? (
            <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
              🎉 Temporada alta: {seasons.join(" · ")}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-foreground/50">
          Cómo leer la tabla
          <HelpTip>
            <span>
              Precio por día (total ÷ días). Por cada competidor, su auto más barato de la categoría, con la cotización
              cuyo retiro cae más cerca de la fecha de la vista. Las cotizaciones viejas cargadas sin fechas cuentan solo
              en Hoy.
            </span>
            <span>
              Debajo de cada precio, la fecha en que se cotizó; ⏱ = cotizado hace más de {data.staleDays} días. «Sin
              disp.» = no tenían autos (reemplaza al precio si se cargó después y no entra en el %; «Disp. limitada» sí
              entra); «—» = no se cotizó; * = se cotizó otro modelo.
            </span>
            <span>
              «Nosotros» es la tarifa de VikRentCar (con temporadas) para los días de la vista, de nuestros autos con esa
              categoría en su ficha; debajo, cuántos están libres esos días.
            </span>
            <span>Tocá un precio para ver el detalle y el link.</span>
          </HelpTip>
        </p>
        <ButtonLink href="/competitor-prices/load" variant="secondary">
          Cargar precios
        </ButtonLink>
      </div>

      <ComparisonTable data={data} alertMarks={alertMarks} focusCategoryId={focus ?? null} />

    </div>
  );
}
