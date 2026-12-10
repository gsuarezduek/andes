/**
 * Orden de la lista de chats. "recent" (por defecto) es el de WhatsApp: último
 * mensaje, entrante o saliente, arriba. "priority" es el triage (urgentes,
 * retiros próximos, después por estado). La elección vive en una cookie del
 * dispositivo, como el tema: es una comodidad de pantalla.
 */
export type ChatSort = "recent" | "priority";

export const CHAT_SORT_COOKIE = "andes-wa-sort";

export const CHAT_SORTS: { value: ChatSort; label: string }[] = [
  { value: "recent", label: "Último mensaje" },
  { value: "priority", label: "Prioridad" },
];

export function parseChatSort(value: string | undefined | null): ChatSort {
  return value === "priority" ? "priority" : "recent";
}

type Sortable = {
  pinnedAt: Date | null;
  lastMessageAt: Date | null;
  rank: number;
  /** `triageRank` (labels.ts): transferidos, no leídos, A confirmar, seguimiento, cotizados, resto. */
  triage: number;
  todayEvent: { at: Date } | null;
  openInquiry: { startDate: Date | null } | null;
};

/** El más reciente primero; un chat sin mensajes va al final. */
function byRecent(a: Sortable, b: Sortable): number {
  return (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0);
}

/** Dentro de las urgentes por fecha: primero quien retira o devuelve hoy, después el retiro más cercano. */
function rankDate(c: Sortable): number {
  return c.todayEvent ? c.todayEvent.at.getTime() - 86_400_000 * 2 : (c.openInquiry?.startDate?.getTime() ?? Infinity);
}

function byPriority(a: Sortable, b: Sortable): number {
  // Urgentes, después consultas con retiro próximo (la más cercana primero) y
  // después el resto, por estado y alertas.
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (a.rank === 1) {
    const diff = rankDate(a) - rankDate(b);
    if (diff) return diff; // NaN (dos sin fecha) cuenta como empate
  }
  return a.triage - b.triage || byRecent(a, b);
}

/**
 * Las fijadas van primero en los dos órdenes, como en WhatsApp. Devuelve una
 * copia: no toca la lista original.
 */
export function sortConversations<T extends Sortable>(list: T[], sort: ChatSort): T[] {
  const compare = sort === "priority" ? byPriority : byRecent;
  return [...list].sort((a, b) => {
    const pinDiff = Number(b.pinnedAt != null) - Number(a.pinnedAt != null);
    return pinDiff || compare(a, b);
  });
}
