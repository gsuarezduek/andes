import "server-only";
import { prisma } from "@/lib/prisma";
import type { RawOptional } from "./types";

/**
 * Copia el catálogo de opcionales de VikRentCar a `WpOptional` (v194), para
 * comparar el pack de km de la web con Configuración (`km-pack-web.ts`). Una
 * lista vacía no toca nada: puede ser un error de lectura, un plugin viejo
 * sin /optionals o el grupo "Económico" apagado. Solo lectura contra WordPress.
 */
export async function syncOptionalsCatalog(optionals: RawOptional[]): Promise<void> {
  if (optionals.length === 0) return;
  await prisma.$transaction([
    ...optionals.map((o) =>
      prisma.wpOptional.upsert({
        where: { wpId: o.id },
        create: { wpId: o.id, name: o.name, cost: o.cost, perDay: o.perDay, hasMany: o.hasMany },
        update: { name: o.name, cost: o.cost, perDay: o.perDay, hasMany: o.hasMany, syncedAt: new Date() },
      }),
    ),
    prisma.wpOptional.deleteMany({ where: { wpId: { notIn: optionals.map((o) => o.id) } } }),
  ]);
}
