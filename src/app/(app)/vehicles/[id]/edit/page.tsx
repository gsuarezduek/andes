import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { VehicleForm } from "../../vehicle-form";
import { updateVehicle } from "../../actions";

export const metadata: Metadata = { title: "Editar vehículo — Andes" };

export default async function EditVehiclePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireUser();

  // dailyRate es un Decimal: un Server Component no puede pasárselo tal cual a
  // VehicleForm (Client Component), así que va aparte como número.
  const [found, competitorCategories] = await Promise.all([
    prisma.vehicle.findUnique({ where: { id } }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
  ]);
  if (!found) notFound();
  const { dailyRate, ...vehicle } = found;

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-5">
      <h1 className="text-2xl font-bold tracking-tight">Editar vehículo</h1>
      <VehicleForm
        action={updateVehicle.bind(null, id)}
        vehicle={vehicle}
        dailyRate={dailyRate != null ? Number(dailyRate) : null}
        cancelHref={`/vehicles/${id}`}
        competitorCategories={competitorCategories}
      />
    </div>
  );
}
