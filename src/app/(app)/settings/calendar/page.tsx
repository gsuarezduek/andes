import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { currentDayRate } from "@/lib/day-rate";
import { getDayRates } from "@/lib/day-rate-server";
import { requireAdmin } from "@/lib/auth-helpers";
import { SectionHeading } from "@/components/ui/section-heading";
import { formatArs } from "@/lib/contract";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { OrderManager, type OrderRow } from "./order-manager";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Calendario — Andes" };

export default async function CalendarSettingsPage() {
  await requireAdmin();

  // Solo la flota propia: los de tercero ordenan su sección del Calendario
  // por marca/modelo (sin editor dedicado todavía — fuera de alcance).
  const [vehicles, dayRates] = await Promise.all([
    prisma.vehicle.findMany({
      where: { ownership: "own", archivedAt: null },
      orderBy: [{ sortOrder: "asc" }, { brand: "asc" }, { model: "asc" }, { plate: "asc" }],
      select: { id: true, plate: true, name: true, brand: true, model: true, dailyRate: true, wpCarId: true },
    }),
    getDayRates(),
  ]);
  const now = new Date();

  const rows: OrderRow[] = vehicles.map((v) => {
    const rate = currentDayRate(v, dayRates, now);
    return {
      id: v.id,
      label: vehicleLabelWithPlate(v),
      rateLabel: rate != null ? `${formatArs(rate)} / día` : "Sin tarifa",
    };
  });

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <SettingsBackLink />
          <h1 className="text-2xl font-bold tracking-tight">Calendario</h1>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <SectionHeading description="Definí en qué orden aparecen los autos en el calendario (de arriba hacia abajo). Se suele ordenar del más caro al más económico; la tarifa se muestra como referencia.">
          Orden de los autos
        </SectionHeading>
        <OrderManager initial={rows} />
      </section>
    </div>
  );
}
