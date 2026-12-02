import type { Metadata } from "next";
import { requireUser } from "@/lib/auth-helpers";
import { getComparisonData } from "@/lib/competitor-prices/comparison";
import { ButtonLink } from "@/components/ui/button";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "./nav";
import { ComparisonTable } from "./comparison-table";
import { AutoUpdatePanel } from "./auto-update-panel";
import { getAutoUpdateStatus } from "@/lib/competitor-prices/status";

export const metadata: Metadata = { title: "Precios de la competencia — Andes" };

export default async function CompetitorPricesPage({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  await requireUser();
  const { offset } = await searchParams;
  const offsetRaw = offset != null ? Number(offset) : undefined;
  const [data, autoStatus] = await Promise.all([
    getComparisonData(Number.isFinite(offsetRaw) ? offsetRaw : undefined),
    getAutoUpdateStatus(),
  ]);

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

      {data.hasAutomatic && data.offsetsAvailable.length > 1 ? (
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
        </div>
      ) : null}

      <ComparisonTable data={data} />

      <p className="text-xs text-foreground/40">
        Precio por día. Por cada competidor se muestra su auto más barato de la categoría; los precios
        cargados a mano (en <span className="font-medium">Competidores</span>) tienen prioridad sobre los
        automáticos. &quot;Nosotros&quot; es la tarifa diaria de nuestros autos con esa categoría asignada en su
        ficha. Click en un precio para ver el detalle.
      </p>
    </div>
  );
}
