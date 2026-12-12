import { prisma } from "@/lib/prisma";
import { formatArs } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { kmPackMismatches } from "@/lib/km-pack-web";

const KIND_LABEL = { car: "Autos", truck: "Camionetas" } as const;

/**
 * Aviso si el pack de km de la web (opcionales de VikRentCar, copiados en cada
 * sync) no coincide con Configuración → Condiciones (v194). Nada si coinciden
 * o si el sync todavía no trajo el catálogo.
 */
export async function KmPackWebAlert() {
  const [optionals, settings] = await Promise.all([
    prisma.wpOptional.findMany({ orderBy: { wpId: "asc" } }),
    prisma.conditionSettings.findUnique({ where: { id: 1 }, select: { kmPackPrice: true, kmPackPriceTruck: true } }),
  ]);
  const n = (v: { toString(): string } | null | undefined) => (v != null ? Number(v) : null);
  const mismatches = kmPackMismatches(
    optionals.map((o) => ({ name: o.name, cost: n(o.cost), perDay: o.perDay })),
    { kmPackPrice: n(settings?.kmPackPrice), kmPackPriceTruck: n(settings?.kmPackPriceTruck) },
  );
  if (mismatches.length === 0) return null;
  const syncedAt = optionals.reduce<Date | null>((max, o) => (!max || o.syncedAt > max ? o.syncedAt : max), null);

  return (
    <div role="alert" className="flex flex-col gap-1 rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
      <p className="font-medium">El pack de km no coincide con la web (VikRentCar)</p>
      <ul className="flex flex-col gap-0.5">
        {mismatches.map((m) => (
          <li key={m.kind}>
            {KIND_LABEL[m.kind]}: acá {m.andes != null ? formatArs(m.andes) : "sin cargar"}, en la web{" "}
            {m.web.cost != null ? formatArs(m.web.cost) : "sin precio"} («{m.web.name}»)
            {m.perDay ? ", y la web lo cobra por día" : ""}.
          </li>
        ))}
      </ul>
      <p className="text-xs">
        El bot, las plantillas y la entrega usan el de acá; la web le cobra el suyo a quien reserva online. Corregí uno de
        los dos (en VikRentCar: Opciones del Vehículo).{syncedAt ? ` Web leída el ${formatDateTime(syncedAt)}.` : ""}
      </p>
    </div>
  );
}
