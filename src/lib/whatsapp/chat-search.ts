/**
 * v244: buscador de mensajes dentro de un chat (barra de la derecha). Puro:
 * lo usa el componente y los tests. Sin mayúsculas ni tildes: «cuanto»
 * encuentra «Cuánto».
 */
import type { HighlightPart } from "@/lib/highlight-match";

/**
 * Pliega tildes carácter por carácter sin cambiar el largo del texto, así los
 * índices de una coincidencia sirven para cortar el original. Un carácter que
 * no se puede plegar sin cambiar su largo (emojis, por ejemplo) queda igual.
 */
export function foldForSearch(text: string): string {
  let out = "";
  for (const ch of text) {
    const folded = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    out += folded.length === ch.length ? folded : ch;
  }
  return out;
}

/** Posiciones [inicio, fin) de cada aparición de `query` en `text`. */
export function findMatches(text: string, query: string): [number, number][] {
  const q = foldForSearch(query.trim());
  if (!q) return [];
  const haystack = foldForSearch(text);
  const ranges: [number, number][] = [];
  let i = haystack.indexOf(q);
  while (i !== -1) {
    ranges.push([i, i + q.length]);
    i = haystack.indexOf(q, i + q.length);
  }
  return ranges;
}

const BEFORE = 40;
const AFTER = 90;

/**
 * El pedazo del mensaje alrededor de la primera coincidencia, en una línea,
 * con todas las coincidencias marcadas. Null si no coincide.
 */
export function searchSnippet(text: string, query: string): HighlightPart[] | null {
  const flat = text.replace(/\s+/g, " ").trim();
  const ranges = findMatches(flat, query);
  if (ranges.length === 0) return null;

  const start = Math.max(0, ranges[0][0] - BEFORE);
  const end = Math.min(flat.length, ranges[0][1] + AFTER);
  const parts: HighlightPart[] = [];
  if (start > 0) parts.push({ text: "…", match: false });
  let cursor = start;
  for (const [from, to] of ranges) {
    if (to <= start) continue;
    if (from >= end) break;
    const a = Math.max(from, start);
    const b = Math.min(to, end);
    if (a > cursor) parts.push({ text: flat.slice(cursor, a), match: false });
    parts.push({ text: flat.slice(a, b), match: true });
    cursor = b;
  }
  if (cursor < end) parts.push({ text: flat.slice(cursor, end), match: false });
  if (end < flat.length) parts.push({ text: "…", match: false });
  return parts;
}
