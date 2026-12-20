/**
 * Km "vigente" de una inspección y detección de lecturas dudosas (v259). Pura,
 * sin dependencias: la usan el gráfico de la ficha (cliente) y los cálculos de
 * km recorridos (servidor).
 *
 * La inspección firmada es inmutable: un km mal tipeado (970.000 en vez de
 * 97.000) se corrige con una `InspectionKmCorrection` aparte, cargada por un
 * admin. Manda la más reciente. El acta sigue mostrando lo firmado.
 */

/** Select de Prisma para traer solo la corrección vigente (la más reciente). */
export const KM_CORRECTION_SELECT = {
  orderBy: { createdAt: "desc" },
  take: 1,
  select: { km: true, reason: true, userName: true, createdAt: true },
} as const;

export type KmCorrectionInfo = { km: number; reason: string; userName: string; createdAt: Date };

/** Corrección vigente: la más reciente, o null si nunca se corrigió. */
export function latestKmCorrection(insp: { kmCorrections?: KmCorrectionInfo[] | null }): KmCorrectionInfo | null {
  const list = insp.kmCorrections ?? [];
  if (list.length === 0) return null;
  return list.reduce((a, b) => (b.createdAt.getTime() > a.createdAt.getTime() ? b : a));
}

/** Km a usar en cálculos y gráficos: el corregido si hay corrección, si no el firmado. */
export function effectiveKm(insp: { km: number; kmCorrections?: { km: number; createdAt: Date }[] | null }): number {
  const list = insp.kmCorrections ?? [];
  if (list.length === 0) return insp.km;
  return list.reduce((a, b) => (b.createdAt.getTime() > a.createdAt.getTime() ? b : a)).km;
}

// Margen para lecturas que "bajan" unos pocos km entre una inspección y la
// siguiente (redondeos de quien carga): no es un error a marcar.
export const KM_DOWN_TOLERANCE = 100;
// Recorrido máximo creíble entre dos lecturas: por día transcurrido, más un
// margen fijo (traslados, días sueltos). Igual que el tope de la devolución.
export const KM_PER_DAY_LIMIT = 1000;
const KM_JUMP_MARGIN = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function compatible(a: { km: number; date: Date }, b: { km: number; date: Date }): boolean {
  if (b.km < a.km - KM_DOWN_TOLERANCE) return false;
  const days = Math.max(0, (b.date.getTime() - a.date.getTime()) / DAY_MS);
  return b.km - a.km <= days * KM_PER_DAY_LIMIT + KM_JUMP_MARGIN;
}

/**
 * Índices de las lecturas dudosas de una serie ordenada por fecha. Busca la
 * secuencia más larga de lecturas coherentes entre sí (el km no baja y no
 * salta más de lo que se puede andar en ese tiempo): lo que queda afuera es
 * dudoso. Así un 970.000 entre 96.000 y 97.500 se marca a él y no a sus
 * vecinos, aunque haya dos lecturas mal seguidas. Una lectura corregida por un
 * admin (`trusted`) pesa más que todas las demás juntas: si choca con otra, la
 * dudosa es la otra. Con menos de 3 lecturas no hay forma de saber cuál es la
 * mala: no marca nada.
 */
export function findSuspiciousKm(points: { km: number; date: Date; trusted?: boolean }[]): Set<number> {
  const n = points.length;
  if (n < 3) return new Set();
  const weight = points.map((p) => (p.trusted ? n + 1 : 1));
  const best = [...weight];
  const prev = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      // `>=`: ante un empate gana la cadena que pasa por la lectura más nueva.
      if (compatible(points[j], points[i]) && best[j] + weight[i] >= best[i]) {
        best[i] = best[j] + weight[i];
        prev[i] = j;
      }
    }
  }
  let end = 0;
  for (let i = 1; i < n; i++) if (best[i] >= best[end]) end = i;
  const kept = new Set<number>();
  for (let i = end; i !== -1; i = prev[i]) kept.add(i);
  const suspicious = new Set<number>();
  for (let i = 0; i < n; i++) if (!kept.has(i)) suspicious.add(i);
  return suspicious;
}
