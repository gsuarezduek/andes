import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | null | undefined;

/**
 * ID del build de Next que está sirviendo este proceso (`.next/BUILD_ID`).
 * Es el mismo que Next compara en cada `router.refresh()`: si el del servidor
 * no coincide con el del JS que tiene abierto el navegador, recarga la página
 * entera (pasa después de cada deploy). `AutoRefresh` lo usa para no refrescar
 * cuando eso borraría lo que el usuario está escribiendo. `null` si no se pudo
 * leer: quien lo use lo trata como "no se sabe".
 */
export function getBuildId(): string | null {
  if (cached !== undefined) return cached;
  try {
    cached = readFileSync(join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim() || null;
  } catch {
    cached = null;
  }
  return cached;
}
