/**
 * Airbnb y Booking suelen sincronizarse entre sí: la estadía de un canal
 * aparece en el feed del otro como un bloqueo ("Not available") — a veces con
 * días de más (buffer de limpieza) o con el límite de fechas corrido un día
 * por cómo cada plataforma cuenta el día de salida. Sin corregirlo, la misma
 * estadía se vería dos (o más) veces en el Calendario como "bloqueos" sueltos.
 * Regla: se agrupan por **solapamiento de fechas** (no exigen coincidencia
 * exacta) las reservas activas de la misma habitación; dentro de un grupo que
 * mezcla más de una procedencia, si al menos una fila "parece" un artefacto de
 * disponibilidad (un bloqueo explícito, o un rótulo genérico tipo "Not
 * available"/"CLOSED" que la otra plataforma pone al reflejar una reserva
 * ajena), se asume que es la misma estadía: se muestra la más "real" y el
 * resto queda oculto. Si ninguna fila del grupo parece un artefacto —dos
 * reservas de canales distintos que simplemente se solapan— no se oculta
 * nada: podría ser un overbooking real entre canales, y eso hay que verlo.
 *
 * Una estadía **con datos cargados por alguien del equipo** (`claimed`: una
 * reserva manual, o una importada con huésped, notas, total o cobros) nunca se
 * oculta: es una estadía real que el equipo está gestionando. Si dos de ellas
 * se pisan, se ven las dos (en carriles distintos).
 *
 * Una fila solo se oculta como reflejo si **lo que se muestra cubre sus
 * noches** (salvo `MIRROR_SLACK_NIGHTS` de margen). Si se extiende más allá de
 * todo lo visible, es otra ocupación y se ve en su propio carril: el iCal de
 * Booking une días cerrados contiguos, así que una reserva pegada a otra llega
 * como un solo evento que empieza dentro de la anterior (v169).
 */

export type MirrorCandidate = {
  id: string;
  roomId: string;
  source: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;
  isBlock: boolean;
  status: "confirmed" | "cancelled";
  externalLabel: string | null;
  createdAt: Date;
  /** Tiene datos cargados por el equipo (ver arriba): nunca se oculta. */
  claimed?: boolean;
};

/** Cuánto "parece real" una reserva: más alto = más probable que sea la original. */
function realness(b: MirrorCandidate): number {
  if (b.source === "manual") return 3;
  if (b.isBlock) return 0;
  if (/not available|closed/i.test(b.externalLabel ?? "")) return 1;
  return 2;
}

/** ¿Esta fila es, por su rótulo, un reflejo de disponibilidad y no una reserva en sí? */
function looksLikeAvailabilityArtifact(b: MirrorCandidate): boolean {
  return b.isBlock || /not available|closed/i.test(b.externalLabel ?? "");
}

/**
 * Agrupa intervalos [startDate, endDate) que se solapan transitivamente,
 * dentro de la misma habitación (algoritmo clásico de "merge intervals",
 * O(n log n) — las fechas "YYYY-MM-DD" comparan igual que la fecha real).
 */
function overlappingClusters(bookings: MirrorCandidate[]): MirrorCandidate[][] {
  const sorted = [...bookings].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const clusters: MirrorCandidate[][] = [];
  let clusterEnd = "";
  for (const b of sorted) {
    if (clusters.length > 0 && b.startDate < clusterEnd) {
      clusters.at(-1)!.push(b);
      if (b.endDate > clusterEnd) clusterEnd = b.endDate;
    } else {
      clusters.push([b]);
      clusterEnd = b.endDate;
    }
  }
  return clusters;
}

/** Devuelve los ids de las reservas que son espejo de otra (para ocultarlas). */
export function findMirroredIds(bookings: MirrorCandidate[]): Set<string> {
  const byRoom = new Map<string, MirrorCandidate[]>();
  for (const b of bookings) {
    if (b.status !== "confirmed") continue;
    const list = byRoom.get(b.roomId) ?? [];
    list.push(b);
    byRoom.set(b.roomId, list);
  }

  const hidden = new Set<string>();
  for (const roomBookings of byRoom.values()) {
    for (const cluster of overlappingClusters(roomBookings)) {
      if (cluster.length < 2) continue;
      // Solo cuenta como espejo si vienen de procedencias distintas.
      if (new Set(cluster.map((b) => b.source)).size < 2) continue;
      // Sin ningún artefacto de disponibilidad en el grupo, podría ser un
      // overbooking real entre canales — no se oculta nada.
      if (!cluster.some(looksLikeAvailabilityArtifact)) continue;
      // Las estadías con datos cargados se ven siempre. Después, de la más
      // "real" a la menos, una fila se oculta solo si lo que se ve ya cubre
      // sus noches (con el margen de `MIRROR_SLACK_NIGHTS`); los bloqueos,
      // siempre. Sin ninguna con datos, la más real se ve igual.
      const kept = cluster.filter((b) => b.claimed);
      const rest = cluster
        .filter((b) => !b.claimed)
        .sort((a, b) => realness(b) - realness(a) || a.createdAt.getTime() - b.createdAt.getTime());
      for (const b of rest) {
        if (kept.length === 0 || (!b.isBlock && uncoveredNights(b, kept) > MIRROR_SLACK_NIGHTS)) kept.push(b);
        else hidden.add(b.id);
      }
    }
  }
  return hidden;
}

/**
 * Noches de una fila que no cubre ninguna de las que se muestran y que igual
 * se aceptan como reflejo: los días de limpieza que una plataforma suma
 * alrededor de la estadía ajena. Una fila que se extiende más allá es otra
 * ocupación (caso real, v169: Booking une en un solo evento una reserva y su
 * extensión —2→9 y 9→28— y la extensión quedaba oculta detrás de la primera).
 */
export const MIRROR_SLACK_NIGHTS = 2;

/** Noches de `b` que no caen dentro de ninguna de `kept`. */
function uncoveredNights(b: MirrorCandidate, kept: MirrorCandidate[]): number {
  let count = 0;
  for (let t = Date.parse(b.startDate); t < Date.parse(b.endDate); t += 86_400_000) {
    const night = new Date(t).toISOString().slice(0, 10);
    if (!kept.some((k) => k.startDate <= night && night < k.endDate)) count++;
  }
  return count;
}
